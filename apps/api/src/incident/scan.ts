import { HttpStatus } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import {
  HEARTBEAT_OFFLINE_MS,
  MODEL_WINDOW_MS,
  WORKER_OFFLINE_INCIDENT_MS,
  countDuplicateAiReplies,
  shouldOpenModelUnavailable,
  shouldOpenOrderApiDown,
  shouldOpenQueueBacklog,
  shouldOpenWorkerIncident,
  unrepliedEscalation,
  wecomIncidentBody,
  wecomNoticeBody,
} from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { enqueueWecomNotice } from "../notify/enqueue";

interface AccountIncidentInput {
  brandId: string;
  dedupKey: string;
  incidentType: string;
  severity: "high" | "critical" | "medium" | "low";
  title: string;
  detail: string;
  resourceType: string;
  resourceId: string;
  /** 心跳一类的重复扫描。间隔内不再追加时间线，也不再发群消息。 */
  repeatAfterMs?: number;
  now?: Date;
  webhookUrl?: string;
  send?: (markdown: string) => Promise<unknown>;
}

/** 同一对象、同一类型未关闭时不新开。高和严重才发企微。 */
export async function openAccountIncident(db: PrismaClient, input: AccountIncidentInput): Promise<"opened" | "appended"> {
  const now = input.now ?? new Date();
  const current = await db.incident.findFirst({
    where: { brandId: input.brandId, dedupKey: input.dedupKey, status: { in: ["open", "acknowledged"] } },
    include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (current) {
    const last = current.events[0];
    const quiet = input.repeatAfterMs && last && now.getTime() - last.createdAt.getTime() < input.repeatAfterMs;
    if (!quiet && last?.kind !== "recovered") {
      await db.incidentEvent.create({
        data: { incidentId: current.id, kind: "repeat", message: input.detail },
      });
    }
    return "appended";
  }
  const created = await db.incident.create({
    data: {
      brandId: input.brandId,
      dedupKey: input.dedupKey,
      incidentType: input.incidentType,
      severity: input.severity,
      status: "open",
      title: input.title,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      events: { create: { kind: "opened", message: input.detail } },
    },
  });
  if (input.severity === "high" || input.severity === "critical") {
    await enqueueWecomNotice(db, {
      brandId: input.brandId,
      conversationId: input.resourceId,
      dedupKey: `incident:${created.id}:opened`,
      platform: "边端",
      reason: input.title,
      nickname: "边端",
      summary: input.detail,
      markdown: wecomIncidentBody({ title: input.title, detail: input.detail }),
      webhookUrl: input.webhookUrl,
      send: input.send,
      now,
    });
  }
  return "opened";
}

/**
 * 打开边端页时扫一遍。还没有单独的定时器。
 * 未关闭的同一边端不新开一张，3 分钟内也不重复写时间线。
 * 心跳恢复只记一笔，状态仍是打开。
 */
export async function scanWorkerIncidents(
  db: PrismaClient,
  input: { brandId: string; now?: Date; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const now = input.now ?? new Date();
  const workers = await db.rpaWorker.findMany({ where: { brandId: input.brandId } });
  let opened = 0;
  for (const worker of workers) {
    const dedupKey = `worker:${worker.id}:worker_offline`;
    const current = await db.incident.findFirst({
      where: { brandId: input.brandId, dedupKey, status: { in: ["open", "acknowledged"] } },
      include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    const stale = shouldOpenWorkerIncident({ status: worker.status, lastHeartbeatAt: worker.lastHeartbeatAt, now });
    if (!stale) {
      const fresh = worker.lastHeartbeatAt && now.getTime() - worker.lastHeartbeatAt.getTime() <= HEARTBEAT_OFFLINE_MS;
      if (current && fresh && current.events[0]?.kind !== "recovered") {
        await db.incidentEvent.create({
          data: { incidentId: current.id, kind: "recovered", message: "心跳已恢复，仍要人工关闭" },
        });
      }
      continue;
    }
    if (current) {
      const last = current.events[0];
      if (!last || now.getTime() - last.createdAt.getTime() >= WORKER_OFFLINE_INCIDENT_MS) {
        await db.incidentEvent.create({
          data: { incidentId: current.id, kind: "repeat", message: "仍然没有心跳" },
        });
      }
      continue;
    }
    const title = `边端离线：${worker.name || worker.code}`;
    const created = await db.incident.create({
      data: {
        brandId: input.brandId,
        dedupKey,
        incidentType: "worker_offline",
        severity: "high",
        status: "open",
        title,
        resourceType: "worker",
        resourceId: worker.id,
        events: { create: { kind: "opened", message: "超过 3 分钟没有心跳" } },
      },
    });
    opened += 1;
    await enqueueWecomNotice(db, {
      brandId: input.brandId,
      conversationId: worker.id,
      dedupKey: `incident:${created.id}:opened`,
      platform: "边端",
      reason: "边端离线",
      nickname: "边端",
      summary: title,
      markdown: wecomIncidentBody({ title, detail: "超过 3 分钟没有心跳" }),
      webhookUrl: input.webhookUrl,
      send: input.send,
      now,
    });
  }
  return opened;
}

/**
 * 发送回执是不确定时开一张单。
 * 同一平台账号还有未关闭的同类单时只追加记录，不再发一条群消息。
 */
export async function openSendUnknownIncident(
  db: PrismaClient,
  input: {
    brandId: string;
    platformAccountId: string;
    accountName: string;
    webhookUrl?: string;
    send?: (markdown: string) => Promise<unknown>;
  },
): Promise<"opened" | "appended"> {
  return openAccountIncident(db, {
    brandId: input.brandId,
    dedupKey: `account:${input.platformAccountId}:send_unknown`,
    incidentType: "send_unknown",
    severity: "high",
    title: `发送结果不确定：${input.accountName}`,
    detail: "没有确认到发出的气泡",
    resourceType: "platform_account",
    resourceId: input.platformAccountId,
    webhookUrl: input.webhookUrl,
    send: input.send,
  });
}

const PAGE_FAULT = {
  login_required: { incidentType: "login_required", title: "需要登录", detail: "页面停在登录，已停止该账号的自动发送", nextStatus: "login_required" },
  page_broken: { incidentType: "page_drift", title: "页面结构失效", detail: "读不到原来的页面结构，已停止该账号的自动发送", nextStatus: "page_drift" },
} as const;

/**
 * 心跳里的页面状态。只把仍在自动发送的账号改成登录失效或结构失效。
 * 人工暂停和风控暂停保持原状态。页面恢复后可以回到自动发送，异常单仍要人工关。
 */
export async function recordPlatformFaults(
  db: PrismaClient,
  input: {
    brandId: string;
    platforms: { meituan: string; douyin: string };
    riskAccountIds?: string[];
    now?: Date;
    webhookUrl?: string;
    send?: (markdown: string) => Promise<unknown>;
  },
): Promise<number> {
  const now = input.now ?? new Date();
  const accounts = await db.platformAccount.findMany({
    where: { brandId: input.brandId },
    include: { platform: true },
  });
  const risks = new Set(input.riskAccountIds ?? []);
  let opened = 0;
  for (const account of accounts) {
    if (risks.has(account.id) || account.automationStatus === "risk_hold") {
      const result = await openAccountIncident(db, {
        brandId: input.brandId,
        dedupKey: `account:${account.id}:risk_hold`,
        incidentType: "risk_hold",
        severity: "high",
        title: `风控暂停：${account.name}`,
        detail: "两个边端同时上报这个账号，两边都停止发送",
        resourceType: "platform_account",
        resourceId: account.id,
        repeatAfterMs: WORKER_OFFLINE_INCIDENT_MS,
        now,
        webhookUrl: input.webhookUrl,
        send: input.send,
      });
      if (result === "opened") opened += 1;
    }
    const page = account.platform.code === "meituan" ? input.platforms.meituan : account.platform.code === "douyin" ? input.platforms.douyin : "";
    const fault = page === "login_required" || page === "page_broken" ? PAGE_FAULT[page] : undefined;
    if (!fault) {
      if (page === "ready" && (account.automationStatus === "login_required" || account.automationStatus === "page_drift")) {
        await db.platformAccount.update({
          where: { id: account.id },
          data: { automationStatus: "active", statusReason: "页面已恢复，异常单仍要人工关闭" },
        });
        const open = await db.incident.findFirst({
          where: {
            brandId: input.brandId,
            resourceId: account.id,
            status: { in: ["open", "acknowledged"] },
            incidentType: { in: ["login_required", "page_drift"] },
          },
          include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
        });
        if (open && open.events[0]?.kind !== "recovered") {
          await db.incidentEvent.create({
            data: { incidentId: open.id, kind: "recovered", message: "页面已恢复，仍要人工关闭" },
          });
        }
      }
      continue;
    }
    if (account.automationStatus === "active") {
      await db.platformAccount.update({
        where: { id: account.id },
        data: { automationStatus: fault.nextStatus, statusReason: fault.detail },
      });
    }
    const result = await openAccountIncident(db, {
      brandId: input.brandId,
      dedupKey: `account:${account.id}:${fault.incidentType}`,
      incidentType: fault.incidentType,
      severity: "high",
      title: `${fault.title}：${account.name}`,
      detail: fault.detail,
      resourceType: "platform_account",
      resourceId: account.id,
      repeatAfterMs: WORKER_OFFLINE_INCIDENT_MS,
      now,
      webhookUrl: input.webhookUrl,
      send: input.send,
    });
    if (result === "opened") opened += 1;
  }
  return opened;
}

/**
 * 打开队列时扫描。满 2 小时没有人工回复就开一张单并通知主管。
 * 满 8 小时把同一张单升为严重，不再新开一张。已经回复过的跳过。
 * 同一张单打开队列时不反复追加时间线。
 */
export async function scanUnrepliedIncidents(
  db: PrismaClient,
  input: { brandId: string; now?: Date; workspaceBase?: string; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const now = input.now ?? new Date();
  const rows = await db.conversation.findMany({
    where: { brandId: input.brandId, lifecycle: "open", serviceMode: { in: ["human", "pending_human"] }, lastInboundAt: { not: null } },
    include: { account: { include: { platform: true } } },
  });
  let changed = 0;
  for (const row of rows) {
    const outbound = await db.message.findFirst({
      where: { conversationId: row.id, direction: "out", senderType: "human" },
      orderBy: { seq: "desc" },
    });
    const level = unrepliedEscalation({
      serviceMode: row.serviceMode,
      lifecycle: row.lifecycle,
      lastInboundAt: row.lastInboundAt,
      lastHumanOutboundAt: outbound?.receivedAt ?? null,
      now,
    });
    if (level === "none") continue;
    const dedupKey = `conversation:${row.id}:takeover_timeout`;
    const current = await db.incident.findFirst({
      where: { brandId: input.brandId, dedupKey, status: { in: ["open", "acknowledged"] } },
    });
    const reason = level === "severe" ? "超过 8 小时没有人工回复" : "超过 2 小时没有人工回复";
    const platform = row.account.platform.code === "douyin" ? "抖音" : "美团";
    const markdown = wecomNoticeBody({
      platform,
      reason,
      summary: "客户消息后还没有人工回复",
      nickname: "客",
      conversationId: row.id,
      workspaceBase: input.workspaceBase,
    });
    if (!current) {
      const created = await db.incident.create({
        data: {
          brandId: input.brandId,
          dedupKey,
          incidentType: "takeover_timeout",
          severity: level === "severe" ? "critical" : "high",
          status: "open",
          title: reason,
          resourceType: "conversation",
          resourceId: row.id,
          events: { create: { kind: "opened", message: reason } },
        },
      });
      await enqueueWecomNotice(db, {
        brandId: input.brandId,
        conversationId: row.id,
        dedupKey: `incident:${created.id}:opened`,
        platform,
        reason,
        nickname: "客",
        summary: "客户消息后还没有人工回复",
        markdown,
        webhookUrl: input.webhookUrl,
        send: input.send,
        now,
      });
      changed += 1;
      continue;
    }
    if (level === "severe" && current.severity !== "critical") {
      await db.incident.update({ where: { id: current.id }, data: { severity: "critical", title: reason } });
      await db.incidentEvent.create({ data: { incidentId: current.id, kind: "escalated", message: reason } });
      await enqueueWecomNotice(db, {
        brandId: input.brandId,
        conversationId: row.id,
        dedupKey: `incident:${current.id}:severe`,
        cooldownDedupKey: `incident:${current.id}:severe`,
        platform,
        reason,
        nickname: "客",
        summary: "客户消息后还没有人工回复",
        markdown,
        webhookUrl: input.webhookUrl,
        send: input.send,
        now,
      });
      changed += 1;
    }
  }
  return changed;
}

/**
 * 打开异常页时扫描。重复回复、模型挂了、待发送积压各开一张。
 * 人工暂停账号上的旧待发送不算积压。
 */
export async function scanMonitorIncidents(
  db: PrismaClient,
  input: { brandId: string; now?: Date; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const now = input.now ?? new Date();
  let opened = 0;
  opened += await scanDuplicateReplyIncident(db, { ...input, now });
  opened += await scanModelUnavailableIncident(db, { ...input, now });
  opened += await scanQueueBacklogIncidents(db, { ...input, now });
  return opened;
}

/** 当天出现过重复 AI 回复就开一张。同一天只开一张。 */
async function scanDuplicateReplyIncident(
  db: PrismaClient,
  input: { brandId: string; now: Date; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const dayStart = new Date(Date.UTC(input.now.getUTCFullYear(), input.now.getUTCMonth(), input.now.getUTCDate()));
  const dayKey = dayStart.toISOString().slice(0, 10);
  const messages = await db.message.findMany({
    where: {
      conversation: { brandId: input.brandId },
      receivedAt: { gte: dayStart },
      OR: [
        { direction: "in" },
        { direction: "out", senderType: { in: ["ai", "system_template"] } },
      ],
    },
    select: { conversationId: true, direction: true, senderType: true, seq: true },
    orderBy: [{ conversationId: "asc" }, { seq: "asc" }],
  });
  if (countDuplicateAiReplies(messages) <= 0) return 0;
  const result = await openAccountIncident(db, {
    brandId: input.brandId,
    dedupKey: `brand:${input.brandId}:duplicate_reply:${dayKey}`,
    incidentType: "duplicate_reply",
    severity: "high",
    title: "重复回复率大于 0",
    detail: "同一条客户消息对应了超过一条 AI 出站",
    resourceType: "brand",
    resourceId: input.brandId,
    now: input.now,
    webhookUrl: input.webhookUrl,
    send: input.send,
  });
  return result === "opened" ? 1 : 0;
}

/** 真正的模型调用失败才算。没有模型密钥时的转人工不算。 */
async function scanModelUnavailableIncident(
  db: PrismaClient,
  input: { brandId: string; now: Date; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const since = new Date(input.now.getTime() - MODEL_WINDOW_MS);
  const runs = await db.aiRun.findMany({
    where: { conversation: { brandId: input.brandId }, createdAt: { gte: since } },
    select: { status: true, reason: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  if (!shouldOpenModelUnavailable({ runs, now: input.now })) return 0;
  const result = await openAccountIncident(db, {
    brandId: input.brandId,
    dedupKey: `brand:${input.brandId}:model_unavailable`,
    incidentType: "model_unavailable",
    severity: "high",
    title: "模型全不可用",
    detail: "最近模型调用失败率过高，或连续超时",
    resourceType: "brand",
    resourceId: input.brandId,
    repeatAfterMs: MODEL_WINDOW_MS,
    now: input.now,
    webhookUrl: input.webhookUrl,
    send: input.send,
  });
  return result === "opened" ? 1 : 0;
}

/** 只扫仍在自动发送的账号。暂停账号上留下的待发送不告警。 */
async function scanQueueBacklogIncidents(
  db: PrismaClient,
  input: { brandId: string; now: Date; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<number> {
  const accounts = await db.platformAccount.findMany({
    where: { brandId: input.brandId, automationStatus: "active" },
  });
  let opened = 0;
  for (const account of accounts) {
    const pending = await db.rpaTask.findMany({
      where: { platformAccountId: account.id, status: { in: ["pending", "claiming"] }, taskType: "send" },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    });
    if (!shouldOpenQueueBacklog({
      automationStatus: account.automationStatus,
      pendingCount: pending.length,
      oldestPendingAt: pending[0]?.createdAt ?? null,
      now: input.now,
    })) continue;
    const result = await openAccountIncident(db, {
      brandId: input.brandId,
      dedupKey: `account:${account.id}:queue_backlog`,
      incidentType: "queue_backlog",
      severity: "high",
      title: `发送队列积压：${account.name}`,
      detail: pending.length > 20 ? `待发送已有 ${pending.length} 条` : "最老的待发送已经超过 3 分钟",
      resourceType: "platform_account",
      resourceId: account.id,
      repeatAfterMs: WORKER_OFFLINE_INCIDENT_MS,
      now: input.now,
      webhookUrl: input.webhookUrl,
      send: input.send,
    });
    if (result === "opened") opened += 1;
  }
  return opened;
}

/**
 * 订单接口连续失败后开单。未配置和身份未确认不算。
 * 同一品牌未关闭时不新开。
 */
export async function openOrderApiDownIncident(
  db: PrismaClient,
  input: {
    brandId: string;
    consecutiveFailures: number;
    webhookUrl?: string;
    send?: (markdown: string) => Promise<unknown>;
  },
): Promise<"opened" | "appended" | "skipped"> {
  if (!shouldOpenOrderApiDown(input.consecutiveFailures)) return "skipped";
  return openAccountIncident(db, {
    brandId: input.brandId,
    dedupKey: `brand:${input.brandId}:order_api_down`,
    incidentType: "order_api_down",
    severity: "high",
    title: "订单接口连续失败",
    detail: `已经连续失败 ${input.consecutiveFailures} 次`,
    resourceType: "brand",
    resourceId: input.brandId,
    webhookUrl: input.webhookUrl,
    send: input.send,
  });
}

/** 关闭要写原因。心跳自己恢复不会走到这里。 */
export async function resolveIncident(
  db: PrismaClient,
  input: { brandId: string; incidentId: string; note: string },
): Promise<{ status: string }> {
  const note = input.note.trim();
  if (note.length < 2) throw new ApiException(HttpStatus.BAD_REQUEST, "note_required", "关闭要写原因");
  const row = await db.incident.findFirst({ where: { id: input.incidentId, brandId: input.brandId } });
  if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "异常不存在");
  if (row.status === "resolved") throw new ApiException(HttpStatus.CONFLICT, "incident_closed", "这张异常已经关闭");
  await db.incident.update({
    where: { id: row.id },
    data: { status: "resolved", resolvedAt: new Date(), resolveNote: note },
  });
  await db.incidentEvent.create({ data: { incidentId: row.id, kind: "resolved", message: note } });
  return { status: "resolved" };
}
