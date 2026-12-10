import { Prisma, PrismaClient } from "@prisma/client";
import { aiAutoReplyEligible, isPageReplay, messageFingerprint, normalizeMessageText, replyNameListed, serviceModeAfterReopen, type AiReplyAudience } from "@aic/contracts";
import { enqueueWecomNotice } from "../notify/enqueue";
import { resolveWecomWebhookUrl } from "../settings/wecom-settings.service";

export interface IngressItem {
  clientItemId: string;
  platformMessageId?: string | null;
  platformConversationKey: string;
  platformCustomerKey: string;
  identityLevel: "strong" | "weak" | "nickname_only";
  nickname?: string | null;
  direction: "in" | "out";
  senderType: "customer" | "ai" | "human" | "system_template" | "platform_system";
  messageType: string;
  contentText?: string | null;
  /** 顾客发来的图片等可访问 URL；有值时图片可进 vision，不再当 opaque。 */
  mediaUrl?: string | null;
  receivedAt: Date;
  platformSentAt?: Date | null;
}

export interface IngressResult {
  clientItemId: string;
  outcome: "accepted" | "duplicate" | "echo" | "rejected" | "skipped";
  messageId?: string;
  conversationId?: string;
  reason?: string;
  /** 便于边端入库后只对顾客入站跑建议，避免回读右侧气泡再次自动回复。 */
  direction?: "in" | "out";
}

const KEY_SOURCE = { strong: "network", weak: "avatar", nickname_only: "provisional" } as const;

/**
 * 按边端给出的顺序逐条入库。
 * 平台消息编号相同视为重复。没有编号时，只有 90 秒内、且当前最后一条就是同一条指纹，才算页面重放。
 */
export async function acceptIngressBatch(
  db: PrismaClient,
  input: { platformAccountId: string; traceId?: string; items: IngressItem[] },
): Promise<IngressResult[]> {
  if (input.items.length === 0 || input.items.length > 20) {
    throw new Error("一批消息要在 1 到 20 条之间");
  }
  const account = await db.platformAccount.findUnique({
    where: { id: input.platformAccountId },
    include: { platform: true },
  });
  if (!account) {
    return input.items.map((item) => ({
      clientItemId: item.clientItemId,
      outcome: "rejected",
      reason: "平台账号不存在",
    }));
  }
  const results: IngressResult[] = [];
  for (const item of input.items) {
    if (!item.platformConversationKey || !item.platformCustomerKey) {
      results.push({
        clientItemId: item.clientItemId,
        outcome: "rejected",
        reason: "缺少会话键或客户键",
        direction: item.direction,
      });
      continue;
    }
    const one = await acceptOne(db, account, item, input.traceId);
    results.push({ ...one, direction: one.direction ?? item.direction });
  }
  return results;
}

/** 单条入库。同一事务里完成去重、建会话和必要时的接管，避免半条消息落库。通知在事务提交后另记，失败不回滚消息。 */
async function acceptOne(
  db: PrismaClient,
  account: { id: string; brandId: string; platform: { code: string } },
  item: IngressItem,
  traceId?: string,
): Promise<IngressResult> {
  type PendingNotice = { taskId: string; conversationId: string; reason: string; nickname: string; summary: string };
  // 嵌套回调里赋值时，用 holder 避免 TS 把外层变量收成 never。
  const noticeHolder: { current: PendingNotice | null } = { current: null };
  const result = await db.$transaction(async (tx): Promise<IngressResult> => {
    if (item.platformMessageId) {
      const existing = await tx.message.findFirst({
        where: { platformAccountId: account.id, platformMessageId: item.platformMessageId },
      });
      if (existing) {
        return { clientItemId: item.clientItemId, outcome: "duplicate", messageId: existing.id, conversationId: existing.conversationId };
      }
    }

    const policy = await loadReplyPolicy(tx, account.brandId);
    // 先落身份再判白名单，避免气泡昵称为空时误跳过已建档顾客。
    const identity = await upsertIdentity(tx, account, item);
    const replyNickname = item.nickname || identity.nickname;
    if (item.direction === "in" && policy.audience === "whitelist" && !replyNameListed(policy.names, replyNickname)) {
      await leaveUnlisted(tx, account.id, item.platformConversationKey);
      return { clientItemId: item.clientItemId, outcome: "skipped", reason: "not_on_whitelist" };
    }
    const opaque = isOpaque(item.messageType, item.contentText, item.mediaUrl);
    const eligible = aiAutoReplyEligible({
      audience: policy.audience,
      names: policy.names,
      nickname: replyNickname,
      customerStatus: identity.customerStatus,
      opaque,
    });
    const conversation = await openConversation(tx, account, identity, item, item.direction === "in" ? eligible : null);
    await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${conversation.id}::uuid FOR UPDATE`;

    const fingerprint = messageFingerprint({
      platformCode: account.platform.code,
      conversationKey: item.platformConversationKey,
      direction: item.direction,
      senderType: item.senderType,
      text: item.contentText ?? "",
    });

    if (item.direction === "out") {
      // 边端右侧一律报 human，AI 待发送指纹是 ai：回声按正文匹配，避免回读出站被当成新消息再触发链路。
      const normalizedOut = normalizeMessageText(item.contentText ?? "");
      const pending = await tx.message.findFirst({
        where: {
          conversationId: conversation.id,
          direction: "out",
          deliveryStatus: { in: ["pending", "sending"] },
          ...(normalizedOut
            ? { contentNormalized: normalizedOut }
            : { dedupFingerprint: fingerprint }),
        },
        orderBy: { createdAt: "desc" },
      });
      if (pending) {
        await tx.message.update({
          where: { id: pending.id },
          data: { deliveryStatus: "sent", platformMessageId: item.platformMessageId ?? undefined },
        });
        await writeEvent(tx, account, conversation, identity, "message.outbound.echo_matched", item.receivedAt, {
          message_id: pending.id,
        });
        // 日报的响应时长只认 outbound.sent。回声匹配表示平台上已经看到这条。
        await writeEvent(
          tx,
          account,
          conversation,
          identity,
          "message.outbound.sent",
          item.receivedAt,
          { message_id: pending.id, sender_type: pending.senderType },
          pending.senderUserId,
        );
        return { clientItemId: item.clientItemId, outcome: "echo", messageId: pending.id, conversationId: conversation.id };
      }
    }

    const last = await tx.message.findFirst({
      where: { conversationId: conversation.id },
      orderBy: { seq: "desc" },
    });
    if (
      !item.platformMessageId &&
      isPageReplay(
        last
          ? { fingerprint: last.dedupFingerprint, direction: last.direction, receivedAt: last.receivedAt }
          : null,
        { fingerprint, direction: item.direction, receivedAt: item.receivedAt },
      )
    ) {
      return {
        clientItemId: item.clientItemId,
        outcome: "duplicate",
        messageId: last?.id,
        conversationId: conversation.id,
        reason: "page_replay",
      };
    }

    const mediaUrl = item.mediaUrl?.trim() || "";
    const summary =
      item.contentText?.trim().slice(0, 80) ||
      (item.messageType === "image" || mediaUrl ? "【图片】" : undefined);
    const bumped = await tx.conversation.update({
      where: { id: conversation.id },
      data: {
        lastSeq: { increment: 1 },
        lastMessageAt: item.receivedAt,
        lastInboundAt: item.direction === "in" ? item.receivedAt : undefined,
        identityStatus: identity.identityStatus,
        // 列表靠这句正文区分会话。没有文字的附件不覆盖已有摘要。
        summaryText: summary || undefined,
      },
    });
    const needsHuman = item.direction === "in" && !eligible;
    const message = await tx.message.create({
      data: {
        conversationId: conversation.id,
        platformAccountId: account.id,
        platformMessageId: emptyToNull(item.platformMessageId),
        platformConversationKey: item.platformConversationKey,
        customerId: identity.customerId,
        direction: item.direction,
        senderType: item.senderType,
        messageType: item.messageType,
        contentText: item.contentText,
        contentNormalized: normalizeMessageText(item.contentText ?? ""),
        seq: bumped.lastSeq,
        dedupFingerprint: fingerprint,
        deliveryStatus: item.direction === "in" ? "received" : "sent",
        platformSentAt: item.platformSentAt,
        receivedAt: item.receivedAt,
        identityConfidence: identity.confidence,
        rawPayload: mediaUrl ? ({ media_url: mediaUrl } as Prisma.InputJsonObject) : undefined,
        traceId,
      },
    });
    if (item.direction === "in") {
      await tx.customer.update({
        where: { id: identity.customerId },
        data: {
          lastInboundAt: item.receivedAt,
          firstInboundAt: identity.firstInboundAt ?? item.receivedAt,
        },
      });
    }
    if (item.direction === "in") {
      await writeEvent(tx, account, conversation, identity, "message.inbound.accepted", item.receivedAt, {
        message_id: message.id,
      });
    } else {
      await writeEvent(tx, account, conversation, identity, "message.outbound.sent", item.receivedAt, {
        message_id: message.id,
        sender_type: item.senderType,
      });
    }
    if (needsHuman) {
      const taskId = await ensureTakeover(tx, conversation.id, message.id, takeoverReason(item, identity.customerStatus));
      if (taskId) {
        noticeHolder.current = {
          taskId,
          conversationId: conversation.id,
          reason: noticeReason(takeoverReason(item, identity.customerStatus)),
          nickname: item.nickname?.trim() || "客",
          summary: item.contentText?.trim() || "客户发来一条没有文字的消息",
        };
      }
    }
    return { clientItemId: item.clientItemId, outcome: "accepted", messageId: message.id, conversationId: conversation.id };
  });
  const notice = noticeHolder.current;
  if (notice) {
    const webhookUrl = await resolveWecomWebhookUrl(db, account.brandId, {
      envFallback: process.env.WECOM_WEBHOOK_URL,
      masterKey: process.env.APP_MASTER_KEY,
    });
    await enqueueWecomNotice(db, {
      brandId: account.brandId,
      conversationId: notice.conversationId,
      dedupKey: `takeover:${notice.taskId}:created`,
      platform: platformLabel(account.platform.code),
      reason: notice.reason,
      summary: notice.summary,
      nickname: notice.nickname,
      workspaceBase: process.env.CORS_ORIGIN,
      webhookUrl,
    });
  }
  return result;
}

/** 按平台客户键找到或新建客户。已经确认过的身份不会被后面的弱识别降回去。 */
async function upsertIdentity(
  tx: Prisma.TransactionClient,
  account: { id: string; brandId: string },
  item: IngressItem,
) {
  const identityStatus = item.identityLevel === "strong" ? "confirmed" : "provisional";
  const confidence = item.identityLevel === "strong" ? 0.95 : item.identityLevel === "weak" ? 0.4 : 0.1;
  const found = await tx.customerPlatformIdentity.findUnique({
    where: { platformAccountId_platformCustomerKey: { platformAccountId: account.id, platformCustomerKey: item.platformCustomerKey } },
    include: { customer: true },
  });
  if (found) {
    const updated = await tx.customerPlatformIdentity.update({
      where: { id: found.id },
      data: {
        nickname: item.nickname ?? undefined,
        lastSeenAt: item.receivedAt,
        identityStatus: found.identityStatus === "confirmed" ? "confirmed" : identityStatus,
      },
      include: { customer: true },
    });
    return {
      id: updated.id,
      customerId: updated.customerId,
      identityStatus: updated.identityStatus,
      confidence,
      customerStatus: updated.customer.status,
      firstInboundAt: updated.customer.firstInboundAt,
      platformCustomerKey: item.platformCustomerKey,
      nickname: item.nickname?.trim() || updated.nickname || "",
    };
  }
  const customer = await tx.customer.create({
    data: {
      brandId: account.brandId,
      customerNo: `C${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase(),
      displayName: item.nickname?.trim() || "未命名客户",
      firstInboundAt: item.direction === "in" ? item.receivedAt : null,
      lastInboundAt: item.direction === "in" ? item.receivedAt : null,
    },
  });
  const created = await tx.customerPlatformIdentity.create({
    data: {
      customerId: customer.id,
      platformAccountId: account.id,
      platformCustomerKey: item.platformCustomerKey,
      keySource: KEY_SOURCE[item.identityLevel],
      confidence,
      identityStatus,
      nickname: item.nickname,
      firstInboundAt: item.receivedAt,
      lastSeenAt: item.receivedAt,
    },
  });
  return {
    id: created.id,
    customerId: customer.id,
    identityStatus,
    confidence,
    customerStatus: customer.status,
    firstInboundAt: customer.firstInboundAt,
    platformCustomerKey: item.platformCustomerKey,
    nickname: item.nickname?.trim() || "",
  };
}

/** 读取本品牌的自动回复范围。没有配置时按白名单，避免测试阶段所有人进 AI。 */
async function loadReplyPolicy(
  tx: Prisma.TransactionClient,
  brandId: string,
): Promise<{ audience: AiReplyAudience; names: string[] }> {
  const policy = await tx.aiReplyPolicy.findUnique({
    where: { brandId },
    include: { entries: true },
  });
  if (policy?.audience === "all") return { audience: "all", names: [] };
  return { audience: "whitelist", names: policy?.entries.map((entry) => entry.name) ?? [] };
}

/** 找到未关闭的会话；没有就重开最近一次，再没有才新建。inboundEligible 为 null 表示这是出站，不改接待模式。 */
async function openConversation(
  tx: Prisma.TransactionClient,
  account: { id: string; brandId: string; platform: { code: string } },
  identity: { id: string; customerId: string; identityStatus: string; customerStatus: string; platformCustomerKey: string },
  item: IngressItem,
  inboundEligible: boolean | null,
) {
  const open = await tx.conversation.findFirst({
    where: {
      platformAccountId: account.id,
      platformConversationKey: item.platformConversationKey,
      lifecycle: "open",
    },
  });
  if (open) return alignOpenConversation(tx, open, inboundEligible);

  const closed = await tx.conversation.findFirst({
    where: {
      platformAccountId: account.id,
      platformConversationKey: item.platformConversationKey,
      lifecycle: "closed",
    },
    orderBy: { updatedAt: "desc" },
  });
  if (closed) {
    const mode = inboundEligible === false || identity.customerStatus === "blocked"
      ? "pending_human"
      : serviceModeAfterReopen(closed.reopenPolicy);
    const reopened = await tx.conversation.update({
      where: { id: closed.id },
      data: {
        lifecycle: "open",
        serviceMode: mode,
        resolution: null,
        closeReason: null,
        version: { increment: 1 },
      },
    });
    await tx.conversationStateLog.create({
      data: {
        conversationId: closed.id,
        fromLifecycle: "closed",
        toLifecycle: "open",
        fromMode: closed.serviceMode,
        toMode: reopened.serviceMode,
        reasonCode: "customer_inbound",
      },
    });
    await writeEvent(tx, account, reopened, identity, "conversation.reopened", item.receivedAt, {
      reopen_policy: closed.reopenPolicy,
    });
    return reopened;
  }

  const mode = inboundEligible === false || identity.customerStatus === "blocked" ? "pending_human" : inboundEligible === true ? "ai" : identity.identityStatus === "confirmed" ? "ai" : "pending_human";
  const created = await tx.conversation.create({
    data: {
      brandId: account.brandId,
      platformAccountId: account.id,
      customerId: identity.customerId,
      identityId: identity.id,
      platformConversationKey: item.platformConversationKey,
      identityStatus: identity.identityStatus,
      lifecycle: "open",
      serviceMode: mode,
      reopenPolicy: "ai",
    },
  });
  await tx.conversationStateLog.create({
    data: {
      conversationId: created.id,
      toLifecycle: "open",
      toMode: mode,
      reasonCode: "created",
    },
  });
  await writeEvent(tx, account, created, identity, "conversation.created", item.receivedAt, {});
  return created;
}

/** 同一会话只留一条待处理的接管。已经有人在处理时不再插一条。新建时返回任务编号，供事务外记通知。 */
async function ensureTakeover(tx: Prisma.TransactionClient, conversationId: string, messageId: string, reasonCode: string): Promise<string | null> {
  const existing = await tx.takeoverTask.findFirst({
    where: { conversationId, status: { in: ["waiting", "processing"] } },
  });
  if (existing) return null;
  const created = await tx.takeoverTask.create({
    data: { conversationId, reasonCode, triggerMessageId: messageId, status: "waiting" },
  });
  return created.id;
}

function platformLabel(code: string): string {
  if (code === "meituan") return "美团";
  if (code === "douyin") return "抖音";
  return code;
}

function noticeReason(code: string): string {
  if (code === "attachment") return "客户发了附件";
  if (code === "customer_blocked") return "客户已拉黑";
  return "需要人工";
}

/** 新消息到达时校正已打开的会话。人工正在接待的不改；不符合自动回复的才转待接管。 */
async function alignOpenConversation<T extends {
  id: string;
  serviceMode: string;
  reopenPolicy: string;
  assigneeUserId: string | null;
  identityStatus: string;
  storeId: string | null;
  storeBindSource: string;
}>(tx: Prisma.TransactionClient, open: T, inboundEligible: boolean | null): Promise<T> {
  if (inboundEligible === null || open.serviceMode === "human" || open.assigneeUserId) return open;
  const processing = await tx.takeoverTask.findFirst({ where: { conversationId: open.id, status: "processing" } });
  if (processing) return open;
  const next = inboundEligible ? "ai" : "pending_human";
  if (open.serviceMode === next) return open;
  if (next === "ai" && open.reopenPolicy === "human") return open;
  const updated = await tx.conversation.update({
    where: { id: open.id },
    data: { serviceMode: next, version: { increment: 1 } },
  });
  await tx.conversationStateLog.create({
    data: {
      conversationId: open.id,
      fromLifecycle: "open",
      toLifecycle: "open",
      fromMode: open.serviceMode,
      toMode: next,
      reasonCode: next === "ai" ? "reply_audience_allowed" : "reply_audience_blocked",
    },
  });
  if (next === "ai") {
    await tx.takeoverTask.updateMany({
      where: { conversationId: open.id, status: "waiting" },
      data: { status: "cancelled" },
    });
  }
  return updated as unknown as T;
}

/** 名单外的客户不再进入 AI 或待接管。已经有人认领的会话保持不动。 */
async function leaveUnlisted(tx: Prisma.TransactionClient, platformAccountId: string, platformConversationKey: string) {
  const open = await tx.conversation.findFirst({
    where: { platformAccountId, platformConversationKey, lifecycle: "open" },
  });
  if (!open || open.assigneeUserId || open.serviceMode === "human" || open.serviceMode === "skipped") return;
  await tx.conversation.update({
    where: { id: open.id },
    data: { serviceMode: "skipped", version: { increment: 1 } },
  });
  await tx.takeoverTask.updateMany({
    where: { conversationId: open.id, status: "waiting" },
    data: { status: "cancelled" },
  });
}

/** 接管原因写给工作台看。拉黑优先于附件，避免只显示成“看不懂的消息”。 */
function takeoverReason(item: IngressItem, customerStatus: string): string {
  if (customerStatus === "blocked") return "customer_blocked";
  if (item.messageType === "image" || item.messageType === "video" || item.messageType === "file") return "attachment";
  return "unknown_message";
}

/**
 * 没有文字且没有可访问图片 URL 的附件不能交给模型瞎猜。
 * 有 mediaUrl 的图片可走 vision；系统提示和表情不算 opaque。
 */
function isOpaque(messageType: string, text?: string | null, mediaUrl?: string | null): boolean {
  if (messageType === "system" || messageType === "text" || messageType === "emoji" || messageType === "order_card") {
    return false;
  }
  if ((messageType === "image" || messageType === "unknown") && mediaUrl?.trim()) return false;
  // 仅「【图片】」占位不算有正文
  const plain = text?.trim() ?? "";
  if (plain && plain !== "【图片】") return false;
  return true;
}

/** 业务事件不挂消息外键，方便以后按日统计时消息已经归档。 */
async function writeEvent(
  tx: Prisma.TransactionClient,
  account: { id: string; brandId: string; platform: { code: string } },
  conversation: { id: string; identityStatus: string; storeId: string | null; storeBindSource: string },
  identity: { customerId: string; platformCustomerKey: string },
  eventName: string,
  occurredAt: Date,
  payload: Prisma.InputJsonObject,
  agentUserId?: string | null,
) {
  await tx.businessEvent.create({
    data: {
      eventName,
      occurredAt,
      statDate: shanghaiDate(occurredAt),
      brandId: account.brandId,
      platformCode: account.platform.code,
      platformAccountId: account.id,
      conversationId: conversation.id,
      customerId: identity.customerId,
      platformCustomerKey: identity.platformCustomerKey,
      identityStatus: conversation.identityStatus,
      storeId: conversation.storeId,
      storeBindSource: conversation.storeBindSource,
      agentUserId: agentUserId ?? null,
      payload,
    },
  });
}

/** 统计日用上海日历，存成 UTC 零点的 date，避免跨时区把同一天拆成两天。 */
function shanghaiDate(value: Date): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  return new Date(`${day}T00:00:00.000Z`);
}

/** 空字符串改成 NULL，这样数据库的唯一约束才不会把“没编号”当成同一个编号。 */
function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
