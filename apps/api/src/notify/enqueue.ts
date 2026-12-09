import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { WECOM_COOLDOWN_MS, wecomAccepted, wecomNoticeBody } from "@aic/contracts";

export interface WecomEnqueueInput {
  brandId: string;
  conversationId: string;
  dedupKey: string;
  platform: string;
  reason: string;
  summary: string;
  nickname: string;
  /** 只按这个去重键做冷却。3 分钟未认领要用自己的键，避免被新建通知的 300 秒挡掉。 */
  cooldownDedupKey?: string;
  cooldownMs?: number;
  /** 管理端地址。链接里只有会话编号，不放令牌。 */
  workspaceBase?: string;
  /** 顾客入站图 URL；markdown 放链接，并尽量再发一条企微 image。 */
  mediaUrl?: string | null;
  /** 异常通知自带正文。不传就用接管模板。 */
  markdown?: string;
  /** 留空就只记账。测试不传真实地址。 */
  webhookUrl?: string;
  now?: Date;
  /** 测试用的发送函数。不传且配了地址时才请求企微。 */
  send?: (markdown: string) => Promise<unknown>;
}

export interface WecomEnqueueResult {
  status: "unsent" | "sent" | "failed" | "cooldown" | "duplicate";
  markdown: string;
}

/**
 * 记一条值班群通知。
 * 同一会话 300 秒内已有记录则不再插一条。同一去重键重复调用也不再插。
 * 没配地址时状态是未发送，不会发 HTTP。
 */
export async function enqueueWecomNotice(db: PrismaClient, input: WecomEnqueueInput): Promise<WecomEnqueueResult> {
  const now = input.now ?? new Date();
  const mediaUrl = input.mediaUrl?.trim() || "";
  const markdown = input.markdown ?? wecomNoticeBody({
    platform: input.platform,
    reason: input.reason,
    summary: input.summary,
    nickname: input.nickname,
    conversationId: input.conversationId,
    workspaceBase: input.workspaceBase,
    imageUrl: mediaUrl || null,
  });
  const recent = await db.notification.findFirst({
    where: {
      brandId: input.brandId,
      channel: "wecom",
      createdAt: { gte: new Date(now.getTime() - (input.cooldownMs ?? WECOM_COOLDOWN_MS)) },
      ...(input.cooldownDedupKey
        ? { dedupKey: input.cooldownDedupKey }
        : { payload: { path: ["conversation_id"], equals: input.conversationId } }),
    },
  });
  if (recent) return { status: "cooldown", markdown };

  const initial = [...input.nickname.trim()][0] ?? "客";
  let createdId: string;
  try {
    const created = await db.notification.create({
      data: {
        brandId: input.brandId,
        dedupKey: input.dedupKey,
        channel: "wecom",
        templateCode: "takeover_created",
        status: "pending",
        payload: {
          conversation_id: input.conversationId,
          platform: input.platform,
          reason: input.reason,
          nickname_initial: initial,
          markdown,
          ...(mediaUrl ? { media_url: mediaUrl } : {}),
        },
      },
    });
    createdId = created.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { status: "duplicate", markdown };
    }
    throw error;
  }

  const webhook = input.webhookUrl?.trim();
  if (!webhook) {
    await finish(db, createdId, "unsent", null);
    return { status: "unsent", markdown };
  }

  let response: unknown;
  try {
    const send = input.send ?? ((text: string) => postWecom(webhook, text));
    response = await send(markdown);
  } catch {
    response = { errcode: -1 };
  }
  const status = wecomAccepted(response) ? "sent" : "failed";
  const code = response && typeof response === "object" && "errcode" in response
    ? String((response as { errcode?: unknown }).errcode)
    : null;
  await finish(db, createdId, status, code);
  // 图失败不影响接管通知本身；企微 image 需服务端拉图转 base64。
  if (status === "sent" && mediaUrl && !input.send) {
    await postWecomImageFromUrl(webhook, mediaUrl).catch(() => null);
  }
  return { status, markdown };
}

async function finish(db: PrismaClient, notificationId: string, status: "unsent" | "sent" | "failed", responseCode: string | null, attempt = 1): Promise<void> {
  await db.notification.update({ where: { id: notificationId }, data: { status } });
  await db.notificationDelivery.create({
    data: { notificationId, attempt, status, responseCode },
  });
}

/** 第 1 次失败后依次等 1 分钟、5 分钟、15 分钟。连同第一次最多 5 次。 */
const RETRY_AFTER_MS = [60_000, 5 * 60_000, 15 * 60_000, 15 * 60_000];

/**
 * 打开通知页时补投到点的失败记录。还没有定时器。
 * 没配地址时不改状态，避免把失败改写成未发送。
 * 第 5 次仍失败就开一张异常单。通道已经失败，不再往群里发这条单。
 */
export async function retryWecomFailures(
  db: PrismaClient,
  input: { brandId: string; webhookUrl?: string; now?: Date; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const webhook = input.webhookUrl?.trim();
  if (!webhook) return 0;
  const now = input.now ?? new Date();
  const rows = await db.notification.findMany({
    where: { brandId: input.brandId, channel: "wecom", status: "failed" },
    include: { deliveries: { orderBy: { attempt: "desc" }, take: 1 } },
  });
  let retried = 0;
  for (const row of rows) {
    const last = row.deliveries[0];
    const attempt = last?.attempt ?? 0;
    if (!last || attempt >= 5) {
      if (last && attempt >= 5 && last.status === "failed") await openWecomExhaustedIncident(db, row.brandId, row.id);
      continue;
    }
    const wait = RETRY_AFTER_MS[attempt - 1] ?? 15 * 60_000;
    if (now.getTime() - last.createdAt.getTime() < wait) continue;
    const markdown = (row.payload as { markdown?: string }).markdown ?? "";
    let response: unknown;
    try {
      const send = input.send ?? ((text: string) => postWecom(webhook, text));
      response = await send(markdown);
    } catch {
      response = { errcode: -1 };
    }
    const status = wecomAccepted(response) ? "sent" : "failed";
    const code = response && typeof response === "object" && "errcode" in response
      ? String((response as { errcode?: unknown }).errcode)
      : null;
    const nextAttempt = attempt + 1;
    await finish(db, row.id, status, code, nextAttempt);
    if (nextAttempt >= 5 && status === "failed") await openWecomExhaustedIncident(db, row.brandId, row.id);
    retried += 1;
  }
  return retried;
}

/**
 * 同一条通知未关闭时不新开。已经关闭过的也不再开，避免每次打开通知页又来一张。
 * 不发企微：这条单就是企微投递失败，再发一次还会失败。
 */
async function openWecomExhaustedIncident(db: PrismaClient, brandId: string, notificationId: string): Promise<void> {
  const dedupKey = `notification:${notificationId}:wecom_exhausted`;
  const existing = await db.incident.findFirst({ where: { brandId, dedupKey } });
  if (existing) return;
  await db.incident.create({
    data: {
      brandId,
      dedupKey,
      incidentType: "wecom_delivery_failed",
      severity: "high",
      status: "open",
      title: "值班群通知发送失败",
      resourceType: "notification",
      resourceId: notificationId,
      events: { create: { kind: "opened", message: "已经投递 5 次，仍没有成功" } },
    },
  });
}

/** 云端才请求企微。调用方没配地址时不会走到这里。 */
export async function postWecom(url: string, markdown: string): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ msgtype: "markdown", markdown: { content: markdown } }),
    signal: AbortSignal.timeout(5000),
  });
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { errcode: response.status || -1 };
  }
}

/**
 * 企微群机器人 image：需原图 JPG/PNG、≤2MB、base64 + md5。
 * 平台图链若防盗链/过期会失败，调用方应忽略错误。
 */
export async function postWecomImageFromUrl(webhook: string, imageUrl: string): Promise<unknown> {
  const src = imageUrl.trim();
  if (!/^https?:\/\//i.test(src)) return { errcode: -1, errmsg: "invalid_image_url" };
  const downloaded = await fetch(src, {
    method: "GET",
    headers: { Accept: "image/*,*/*" },
    signal: AbortSignal.timeout(8_000),
    redirect: "follow",
  });
  if (!downloaded.ok) return { errcode: downloaded.status || -1, errmsg: "image_fetch_failed" };
  const buf = Buffer.from(await downloaded.arrayBuffer());
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
    return { errcode: -1, errmsg: "image_size" };
  }
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  if (!isPng && !isJpg) return { errcode: -1, errmsg: "image_format" };
  const md5 = createHash("md5").update(buf).digest("hex");
  const base64 = buf.toString("base64");
  const response = await fetch(webhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ msgtype: "image", image: { base64, md5 } }),
    signal: AbortSignal.timeout(8_000),
  });
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { errcode: response.status || -1 };
  }
}
