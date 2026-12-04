import type { PrismaClient } from "@prisma/client";
import { enqueueWecomNotice } from "./enqueue";

/** 待认领满 3 分钟再发一条。冷却按这条升级自己算，默认 180 秒。 */
export const UNCLAIMED_NOTICE_MS = 3 * 60 * 1000;
export const UNCLAIMED_COOLDOWN_MS = 180_000;

/**
 * 打开队列时扫待认领。还没有定时器。
 * 和新建接管不是同一个去重键，所以不会被第一条的 300 秒冷却吃掉。
 */
export async function notifyUnclaimedTakeovers(
  db: PrismaClient,
  input: {
    brandId: string;
    now?: Date;
    workspaceBase?: string;
    webhookUrl?: string;
    send?: (markdown: string) => Promise<unknown>;
  },
): Promise<number> {
  const now = input.now ?? new Date();
  const tasks = await db.takeoverTask.findMany({
    where: {
      status: "waiting",
      createdAt: { lte: new Date(now.getTime() - UNCLAIMED_NOTICE_MS) },
      conversation: { brandId: input.brandId, lifecycle: "open", serviceMode: "pending_human" },
    },
    include: { conversation: { include: { customer: true, account: { include: { platform: true } } } } },
  });
  let noted = 0;
  for (const task of tasks) {
    const platform = task.conversation.account.platform.code === "douyin" ? "抖音" : "美团";
    const dedupKey = `takeover:${task.id}:unclaimed`;
    const result = await enqueueWecomNotice(db, {
      brandId: input.brandId,
      conversationId: task.conversationId,
      dedupKey,
      cooldownDedupKey: dedupKey,
      cooldownMs: UNCLAIMED_COOLDOWN_MS,
      platform,
      reason: "超过 3 分钟还没有人认领",
      nickname: task.conversation.customer.displayName,
      summary: task.conversation.summaryText ?? "还没有摘要",
      workspaceBase: input.workspaceBase,
      webhookUrl: input.webhookUrl,
      send: input.send,
      now,
    });
    if (result.status !== "cooldown" && result.status !== "duplicate") noted += 1;
  }
  return noted;
}
