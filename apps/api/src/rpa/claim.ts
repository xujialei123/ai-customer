import { PrismaClient } from "@prisma/client";
import { ackStatus, claimAction } from "@aic/contracts";

export class ClaimRejected extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/**
 * 把占坑写进出站消息。
 * 20 秒内再次调用不会把状态改掉，避免两个轮次各点一次发送。
 */
export async function applyClaim(
  db: PrismaClient,
  messageId: string,
  now: Date,
): Promise<"claim" | "skip" | "takeover"> {
  const message = await db.message.findUnique({ where: { id: messageId } });
  if (!message || message.direction !== "out") return "skip";
  const action = claimAction({ deliveryStatus: message.deliveryStatus, claimedAt: message.claimedAt }, now);
  if (action === "skip") return "skip";
  const updated = await db.message.updateMany({
    where: { id: messageId, deliveryStatus: message.deliveryStatus, claimedAt: message.claimedAt },
    data: { deliveryStatus: "claiming", claimedAt: now, attemptCount: { increment: 1 } },
  });
  return updated.count === 1 ? action : "skip";
}

/**
 * 回执只相信「气泡已经出现」。
 * result 写成 sent 但 bubbleSeen 不是 true 时，消息保持原状态。
 */
export async function applyAck(
  db: PrismaClient,
  input: { messageId: string; result: "sent" | "not_sent" | "uncertain"; bubbleSeen: boolean },
): Promise<"sent" | "claim_failed" | "unknown"> {
  const next = ackStatus(input.result, input.bubbleSeen);
  if (next === "rejected") {
    throw new ClaimRejected("bubble_not_confirmed", "没有确认到自己的气泡，不能记成已发送");
  }
  const message = await db.message.findUnique({ where: { id: input.messageId } });
  if (!message) throw new ClaimRejected("message_missing", "出站消息不存在");
  if (message.deliveryStatus === "sent") return "sent";
  if (next === "sent") {
    await db.message.update({ where: { id: message.id }, data: { deliveryStatus: "sent" } });
    return "sent";
  }
  if (next === "unknown" || (next === "claim_failed" && message.attemptCount >= 3)) {
    await db.message.update({
      where: { id: message.id },
      data: { deliveryStatus: "unknown", lastErrorCode: input.result === "uncertain" ? "bubble_uncertain" : "bubble_missing" },
    });
    return "unknown";
  }
  await db.message.update({
    where: { id: message.id },
    data: { deliveryStatus: "claim_failed", lastErrorCode: "bubble_missing" },
  });
  return "claim_failed";
}
