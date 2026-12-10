import { HttpStatus } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { aiIdleResolution, messageFingerprint, normalizeMessageText, reopenPolicyForClose, replyBlockReason, shouldCloseAiIdle, shouldReleaseAssignee } from "@aic/contracts";
import { ApiException } from "../common/api-exception";

const HUMAN_REPLY_TTL_MS = 10 * 60 * 1000;
const AI_REPLY_TTL_MS = 10 * 60 * 1000;

/**
 * 认领后会话进入人工，处理人是当前客服。
 * 已经由别人接待的会话不能抢走。
 */
export async function claimConversation(
  db: PrismaClient,
  input: { brandId: string; conversationId: string; actorUserId: string },
): Promise<{ service_mode: string; assignee_user_id: string }> {
  const current = await db.conversation.findFirst({ where: { id: input.conversationId, brandId: input.brandId } });
  if (!current) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "会话不存在");
  if (current.lifecycle !== "open") throw new ApiException(HttpStatus.CONFLICT, "conversation_closed", "会话已关闭");
  if (current.serviceMode === "human" && current.assigneeUserId === input.actorUserId) {
    return { service_mode: "human", assignee_user_id: input.actorUserId };
  }
  if (current.serviceMode === "human") {
    throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "当前处理人不是你");
  }
  if (current.serviceMode !== "ai" && current.serviceMode !== "pending_human") {
    throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "当前模式不能接管");
  }
  const profile = await db.agentProfile.findUnique({ where: { userId: input.actorUserId } });
  const maxConcurrent = profile?.maxConcurrent ?? 10;
  const openCount = await db.conversation.count({
    where: { brandId: input.brandId, assigneeUserId: input.actorUserId, lifecycle: "open", serviceMode: "human" },
  });
  if (openCount >= maxConcurrent) {
    throw new ApiException(HttpStatus.CONFLICT, "agent_capacity_full", `当前接待已达上限 ${maxConcurrent}`);
  }
  const updated = await db.conversation.updateMany({
    where: { id: current.id, version: current.version, lifecycle: "open" },
    data: { serviceMode: "human", assigneeUserId: input.actorUserId, version: { increment: 1 } },
  });
  if (updated.count !== 1) throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "会话状态已经变化，请刷新后再试");
  await db.conversationStateLog.create({
    data: {
      conversationId: current.id,
      fromLifecycle: "open",
      toLifecycle: "open",
      fromMode: current.serviceMode,
      toMode: "human",
      reasonCode: "manual_takeover",
      operatorId: input.actorUserId,
    },
  });
  await db.takeoverTask.updateMany({
    where: { conversationId: current.id, status: "waiting" },
    data: { status: "processing", assigneeUserId: input.actorUserId, claimedAt: new Date() },
  });
  // 客服绩效按认领事件统计接管量。没有事件时排行榜会是空的。
  const account = await db.platformAccount.findUnique({
    where: { id: current.platformAccountId },
    include: { platform: true },
  });
  const identity = await db.customerPlatformIdentity.findUnique({ where: { id: current.identityId } });
  if (account && identity) {
    const now = new Date();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    await db.businessEvent.create({
      data: {
        eventName: "takeover.claimed",
        occurredAt: now,
        statDate: new Date(`${day}T00:00:00.000Z`),
        brandId: current.brandId,
        platformCode: account.platform.code,
        platformAccountId: account.id,
        conversationId: current.id,
        customerId: identity.customerId,
        platformCustomerKey: identity.platformCustomerKey,
        identityStatus: current.identityStatus,
        storeId: current.storeId,
        storeBindSource: current.storeBindSource,
        agentUserId: input.actorUserId,
        payload: { reason: "manual_takeover" },
      },
    });
  }
  return { service_mode: "human", assignee_user_id: input.actorUserId };
}

const SENSITIVE_RETURN = new Set(["complaint", "refund", "compensation", "damage", "loss"]);

/**
 * 转给另一名启用中的客服。原处理人立刻不能再发。
 * 还没有在线状态，所以不按在线筛选；离线的人不会被自动派单。
 */
export async function transferConversation(
  db: PrismaClient,
  input: { brandId: string; conversationId: string; actorUserId: string; targetUserId: string; supervisor: boolean },
): Promise<{ assignee_user_id: string }> {
  if (input.targetUserId === input.actorUserId) {
    throw new ApiException(HttpStatus.CONFLICT, "transfer_self", "不能转给自己");
  }
  const current = await db.conversation.findFirst({ where: { id: input.conversationId, brandId: input.brandId } });
  if (!current) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "会话不存在");
  if (current.lifecycle !== "open") throw new ApiException(HttpStatus.CONFLICT, "conversation_closed", "会话已关闭");
  if (current.serviceMode !== "human") throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "只有人工处理中的会话可以转交");
  if (current.assigneeUserId !== input.actorUserId && !input.supervisor) {
    throw new ApiException(HttpStatus.FORBIDDEN, "not_assignee", "只有处理人或主管可以转交");
  }
  const target = await db.user.findFirst({ where: { id: input.targetUserId, brandId: input.brandId, status: "active" } });
  if (!target) throw new ApiException(HttpStatus.NOT_FOUND, "agent_not_found", "客服不存在或未启用");
  const updated = await db.conversation.updateMany({
    where: { id: current.id, version: current.version, lifecycle: "open", serviceMode: "human" },
    data: { assigneeUserId: target.id, version: { increment: 1 } },
  });
  if (updated.count !== 1) throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "会话状态已经变化，请刷新后再试");
  await db.conversationStateLog.create({
    data: {
      conversationId: current.id,
      fromLifecycle: "open",
      toLifecycle: "open",
      fromMode: "human",
      toMode: "human",
      reasonCode: "reassigned",
      operatorId: input.actorUserId,
    },
  });
  await db.takeoverTask.updateMany({
    where: { conversationId: current.id, status: "processing" },
    data: { assigneeUserId: target.id },
  });
  return { assignee_user_id: target.id };
}

/**
 * 交还 AI。投诉、退款、赔偿、损坏、丢失必须写原因。
 * 当前这条顾客消息记在已完成的接管上，之后打开会话不会再为它补一条自动回复。
 */
export async function returnConversationToAi(
  db: PrismaClient,
  input: { brandId: string; conversationId: string; actorUserId: string; note: string; supervisor: boolean },
): Promise<{ service_mode: "ai" }> {
  const current = await db.conversation.findFirst({ where: { id: input.conversationId, brandId: input.brandId } });
  if (!current) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "会话不存在");
  if (current.lifecycle !== "open") throw new ApiException(HttpStatus.CONFLICT, "conversation_closed", "会话已关闭");
  const assignee = current.serviceMode === "human" && current.assigneeUserId === input.actorUserId;
  if (!assignee && !input.supervisor) throw new ApiException(HttpStatus.FORBIDDEN, "not_assignee", "只有处理人或主管可以交还");
  if (current.serviceMode !== "human" && current.serviceMode !== "pending_human") {
    throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "当前模式不能交还");
  }
  const openTasks = await db.takeoverTask.findMany({
    where: { conversationId: current.id, status: { in: ["waiting", "processing"] } },
  });
  if (openTasks.some((task) => SENSITIVE_RETURN.has(task.reasonCode)) && input.note.trim().length < 2) {
    throw new ApiException(HttpStatus.CONFLICT, "return_reason_required", "投诉、退款、赔偿、损坏或丢失要写明交还原因");
  }
  const latest = await db.message.findFirst({
    where: { conversationId: current.id, direction: "in", senderType: "customer" },
    orderBy: { seq: "desc" },
  });
  const updated = await db.conversation.updateMany({
    where: { id: current.id, version: current.version, lifecycle: "open" },
    data: { serviceMode: "ai", assigneeUserId: null, reopenPolicy: "ai", version: { increment: 1 } },
  });
  if (updated.count !== 1) throw new ApiException(HttpStatus.CONFLICT, "conversation_mode_conflict", "会话状态已经变化，请刷新后再试");
  await db.conversationStateLog.create({
    data: {
      conversationId: current.id,
      fromLifecycle: "open",
      toLifecycle: "open",
      fromMode: current.serviceMode,
      toMode: "ai",
      reasonCode: "return_to_ai",
      operatorId: input.actorUserId,
    },
  });
  const now = new Date();
  const reasonCode = openTasks[0]?.reasonCode ?? "manual_takeover";
  // 交还时不要把 trigger 改成「当前最后一句」。人工期间顾客新说的「你好」会被误判成 already_reviewed 再转人工。
  // 保留原接管触发消息，只挡住那条已审过的；新消息交还给 AI 后应正常建议。
  if (openTasks.length > 0) {
    await db.takeoverTask.updateMany({
      where: { id: { in: openTasks.map((task) => task.id) } },
      data: { status: "done", completionAction: "return_to_ai", completedAt: now },
    });
  } else {
    await db.takeoverTask.create({
      data: {
        conversationId: current.id,
        reasonCode: "manual_takeover",
        status: "done",
        completionAction: "return_to_ai",
        completedAt: now,
        triggerMessageId: latest?.id ?? null,
        assigneeUserId: input.actorUserId,
      },
    });
  }
  const account = await db.platformAccount.findUnique({
    where: { id: current.platformAccountId },
    include: { platform: true },
  });
  const identity = await db.customerPlatformIdentity.findUnique({ where: { id: current.identityId } });
  if (account && identity) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    await db.businessEvent.create({
      data: {
        eventName: "takeover.completed",
        occurredAt: now,
        statDate: new Date(`${day}T00:00:00.000Z`),
        brandId: current.brandId,
        platformCode: account.platform.code,
        platformAccountId: account.id,
        conversationId: current.id,
        customerId: identity.customerId,
        platformCustomerKey: identity.platformCustomerKey,
        identityStatus: current.identityStatus,
        storeId: current.storeId,
        storeBindSource: current.storeBindSource,
        agentUserId: input.actorUserId,
        payload: { reason_code: reasonCode, completion_action: "return_to_ai", note: input.note.trim().slice(0, 80) },
      },
    });
  }
  return { service_mode: "ai" };
}

/**
 * 人工回复先写成待发送。平台上还没有点击发送，不能记成已送达。
 * 同一个幂等键再点一次，返回原来那条，不另起一条。
 */
export async function createHumanReply(
  db: PrismaClient,
  input: { brandId: string; conversationId: string; actorUserId: string; text: string; idempotencyKey: string },
): Promise<{ id: string; delivery_status: string; content_text: string | null }> {
  const existing = await db.message.findFirst({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.conversationId !== input.conversationId) {
      throw new ApiException(HttpStatus.CONFLICT, "idempotency_conflict", "这个幂等键已经用于别的会话");
    }
    return { id: existing.id, delivery_status: existing.deliveryStatus, content_text: existing.contentText };
  }
  const current = await db.conversation.findFirst({
    where: { id: input.conversationId, brandId: input.brandId },
    include: { account: { include: { platform: true } }, customer: true },
  });
  if (!current) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "会话不存在");
  const block = replyBlockReason({
    lifecycle: current.lifecycle,
    serviceMode: current.serviceMode,
    assigneeUserId: current.assigneeUserId,
    actorUserId: input.actorUserId,
  });
  if (block) throw new ApiException(HttpStatus.CONFLICT, blockCode(block), block);

  const now = new Date();
  const nickname = current.customer.displayName.trim();
  const platformCode = current.account.platform.code;
  try {
    const message = await db.$transaction(async (tx) => {
      const fresh = await tx.conversation.update({
        where: { id: current.id },
        data: { lastSeq: { increment: 1 }, lastMessageAt: now, version: { increment: 1 } },
      });
      const created = await tx.message.create({
        data: {
          conversationId: current.id,
          platformAccountId: current.platformAccountId,
          platformConversationKey: current.platformConversationKey,
          customerId: current.customerId,
          direction: "out",
          senderType: "human",
          senderUserId: input.actorUserId,
          messageType: "text",
          contentText: input.text,
          contentNormalized: normalizeMessageText(input.text),
          seq: fresh.lastSeq,
          dedupFingerprint: messageFingerprint({
            platformCode,
            conversationKey: current.platformConversationKey,
            direction: "out",
            senderType: "human",
            text: input.text,
          }),
          deliveryStatus: "pending",
          receivedAt: now,
          idempotencyKey: input.idempotencyKey,
          expiresAt: new Date(now.getTime() + HUMAN_REPLY_TTL_MS),
        },
      });
      // 人工出站不受管理端自动发送闸门限制；边端按昵称打开会话后点发送。
      await tx.rpaTask.create({
        data: {
          platformAccountId: current.platformAccountId,
          messageId: created.id,
          taskType: "send",
          payload: {
            text: input.text,
            nickname,
            platform_code: platformCode,
            conversation_id: current.id,
          },
          idempotencyKey: input.idempotencyKey,
          status: "pending",
        },
      });
      return created;
    });
    return { id: message.id, delivery_status: message.deliveryStatus, content_text: message.contentText };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await db.message.findFirst({ where: { idempotencyKey: input.idempotencyKey } });
      if (winner && winner.conversationId === input.conversationId) {
        return { id: winner.id, delivery_status: winner.deliveryStatus, content_text: winner.contentText };
      }
    }
    throw error;
  }
}

/**
 * 自动发送开闸时：把 AI 建议写成待发送出站，并挂一条 send 任务给边端。
 * 同一入站已有 AI 出站时直接返回原消息，不双发。
 */
export async function createAiAutoReply(
  db: PrismaClient,
  input: {
    brandId: string;
    conversationId: string;
    triggerMessageId: string;
    text: string;
    nickname: string;
    platformCode: string;
  },
): Promise<{ id: string; delivery_status: string; created: boolean } | null> {
  const text = input.text.trim();
  if (!text) return null;
  const existing = await db.message.findFirst({
    where: {
      conversationId: input.conversationId,
      replyToMessageId: input.triggerMessageId,
      senderType: { in: ["ai", "system_template"] },
      deliveryStatus: { notIn: ["cancelled", "superseded", "expired"] },
    },
    orderBy: { seq: "desc" },
  });
  if (existing) {
    return { id: existing.id, delivery_status: existing.deliveryStatus, created: false };
  }
  const trigger = await db.message.findUnique({
    where: { id: input.triggerMessageId },
    select: { id: true, seq: true, contentNormalized: true, conversationId: true },
  });
  if (!trigger || trigger.conversationId !== input.conversationId) return null;
  // 边端回读把同一句顾客话再次入库时：更早同文入站若已有 AI 回复，不再对「新 id」双发。
  const normalized = (trigger.contentNormalized || "").trim();
  if (normalized) {
    const priorSameInbound = await db.message.findFirst({
      where: {
        conversationId: input.conversationId,
        direction: "in",
        contentNormalized: normalized,
        seq: { lt: trigger.seq },
        id: { not: trigger.id },
      },
      orderBy: { seq: "desc" },
      select: { id: true },
    });
    if (priorSameInbound) {
      const priorReply = await db.message.findFirst({
        where: {
          conversationId: input.conversationId,
          replyToMessageId: priorSameInbound.id,
          senderType: { in: ["ai", "system_template"] },
          deliveryStatus: { notIn: ["cancelled", "superseded", "expired"] },
        },
        orderBy: { seq: "desc" },
      });
      if (priorReply) {
        return { id: priorReply.id, delivery_status: priorReply.deliveryStatus, created: false };
      }
    }
  }
  const current = await db.conversation.findFirst({
    where: { id: input.conversationId, brandId: input.brandId },
    include: { account: { include: { platform: true } }, identity: true },
  });
  // pending_human：待人工接管但未 claim 前仍可自动发，避免入库后哑巴。
  if (
    !current ||
    current.lifecycle !== "open" ||
    (current.serviceMode !== "ai" && current.serviceMode !== "pending_human")
  ) {
    return null;
  }
  const now = new Date();
  const idempotencyKey = `ai-auto:${input.triggerMessageId}`;
  const prior = await db.message.findFirst({ where: { idempotencyKey } });
  if (prior) return { id: prior.id, delivery_status: prior.deliveryStatus, created: false };
  const nickname = (input.nickname || current.identity?.nickname || "").trim();
  try {
    const message = await db.$transaction(async (tx) => {
      const fresh = await tx.conversation.update({
        where: { id: current.id },
        data: { lastSeq: { increment: 1 }, lastMessageAt: now, version: { increment: 1 } },
      });
      const created = await tx.message.create({
        data: {
          conversationId: current.id,
          platformAccountId: current.platformAccountId,
          platformConversationKey: current.platformConversationKey,
          customerId: current.customerId,
          direction: "out",
          senderType: "ai",
          messageType: "text",
          contentText: text,
          contentNormalized: normalizeMessageText(text),
          seq: fresh.lastSeq,
          replyToMessageId: input.triggerMessageId,
          dedupFingerprint: messageFingerprint({
            platformCode: current.account.platform.code,
            conversationKey: current.platformConversationKey,
            direction: "out",
            senderType: "ai",
            text,
          }),
          deliveryStatus: "pending",
          receivedAt: now,
          idempotencyKey,
          expiresAt: new Date(now.getTime() + AI_REPLY_TTL_MS),
        },
      });
      await tx.rpaTask.create({
        data: {
          platformAccountId: current.platformAccountId,
          messageId: created.id,
          taskType: "send",
          payload: {
            text,
            nickname,
            platform_code: input.platformCode || current.account.platform.code,
            conversation_id: current.id,
            reply_to_message_id: input.triggerMessageId,
          },
          idempotencyKey,
          status: "pending",
        },
      });
      return created;
    });
    return { id: message.id, delivery_status: message.deliveryStatus, created: true };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await db.message.findFirst({ where: { idempotencyKey } });
      if (winner) return { id: winner.id, delivery_status: winner.deliveryStatus, created: false };
    }
    throw error;
  }
}

/** 把拦下发送的中文原因收成稳定错误码，前端可以按码区分，不必解析句子。 */
function blockCode(message: string): string {
  if (message === "会话已关闭") return "conversation_closed";
  if (message === "待认领") return "need_claim";
  return "need_takeover";
}

const PENDING_DELIVERY = ["pending", "sending", "claiming"];

/**
 * 打开队列时顺手扫描。还没有每分钟定时器。
 * 只关闭全程 AI、最后一条出站已送达、安静满 30 分钟、且没有未完成人工任务的会话。
 * 最后一条是人工发出的不关。关闭失败不挡队列。
 */
export async function closeIdleAiConversations(db: PrismaClient, brandId: string, now = new Date()): Promise<string[]> {
  const rows = await db.conversation.findMany({
    where: { brandId, lifecycle: "open", serviceMode: "ai", lastInboundAt: { not: null } },
    select: { id: true, version: true, serviceMode: true, lifecycle: true, lastInboundAt: true },
  });
  const closedIds: string[] = [];
  for (const row of rows) {
    const [logs, lastOutbound, openTasks, pendingMessages, pendingTasks, lastRun] = await Promise.all([
      db.conversationStateLog.findMany({ where: { conversationId: row.id }, select: { toMode: true } }),
      db.message.findFirst({ where: { conversationId: row.id, direction: "out" }, orderBy: { seq: "desc" } }),
      db.takeoverTask.count({ where: { conversationId: row.id, status: { in: ["waiting", "processing"] } } }),
      db.message.count({ where: { conversationId: row.id, direction: "out", deliveryStatus: { in: PENDING_DELIVERY } } }),
      db.rpaTask.count({ where: { message: { conversationId: row.id }, status: { in: ["pending", "claiming"] } } }),
      db.aiRun.findFirst({ where: { conversationId: row.id }, orderBy: { createdAt: "desc" } }),
    ]);
    const ready = shouldCloseAiIdle({
      serviceMode: row.serviceMode,
      lifecycle: row.lifecycle,
      lastInboundAt: row.lastInboundAt,
      now,
      hasOpenHumanTask: openTasks > 0,
      hasPendingOutbound: pendingMessages > 0 || pendingTasks > 0,
      modeHistory: logs.map((item) => item.toMode),
      lastOutbound: lastOutbound ? { senderType: lastOutbound.senderType, deliveryStatus: lastOutbound.deliveryStatus } : null,
    });
    if (!ready) continue;
    const resolution = aiIdleResolution(lastRun?.reason ?? null);
    const updated = await db.conversation.updateMany({
      where: { id: row.id, version: row.version, lifecycle: "open", serviceMode: "ai" },
      data: {
        lifecycle: "closed",
        resolution,
        closeReason: "ai_idle_timeout",
        reopenPolicy: reopenPolicyForClose(resolution),
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) continue;
    await db.conversationStateLog.create({
      data: {
        conversationId: row.id,
        fromLifecycle: "open",
        toLifecycle: "closed",
        fromMode: "ai",
        toMode: "ai",
        reasonCode: "ai_idle_timeout",
      },
    });
    closedIds.push(row.id);
  }
  return closedIds;
}

/**
 * 打开队列时顺手扫描。还没有每分钟定时器。
 * 只放回满 4 小时仍无人工回复的会话，已回复的不动。
 */
export async function releaseStaleAssignees(db: PrismaClient, brandId: string, now = new Date()): Promise<number> {
  const rows = await db.conversation.findMany({
    where: { brandId, lifecycle: "open", serviceMode: "human", lastInboundAt: { not: null } },
    select: { id: true, version: true, lastInboundAt: true },
  });
  let released = 0;
  for (const row of rows) {
    const outbound = await db.message.findFirst({
      where: { conversationId: row.id, direction: "out", senderType: "human" },
      orderBy: { seq: "desc" },
    });
    if (!shouldReleaseAssignee({
      serviceMode: "human",
      lifecycle: "open",
      lastInboundAt: row.lastInboundAt,
      lastHumanOutboundAt: outbound?.receivedAt ?? null,
      now,
    })) continue;
    const updated = await db.conversation.updateMany({
      where: { id: row.id, version: row.version, lifecycle: "open", serviceMode: "human" },
      data: { serviceMode: "pending_human", assigneeUserId: null, version: { increment: 1 } },
    });
    if (updated.count !== 1) continue;
    await db.conversationStateLog.create({
      data: {
        conversationId: row.id,
        fromLifecycle: "open",
        toLifecycle: "open",
        fromMode: "human",
        toMode: "pending_human",
        reasonCode: "assignee_timeout",
      },
    });
    await db.takeoverTask.updateMany({
      where: { conversationId: row.id, status: "processing" },
      data: { status: "waiting", assigneeUserId: null },
    });
    released += 1;
  }
  return released;
}
