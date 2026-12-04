/** 任务积压：仍在自动发送的账号，待发送超过 20，或最老一条超过 3 分钟。 */
export const QUEUE_BACKLOG_COUNT = 20;
export const QUEUE_BACKLOG_AGE_MS = 3 * 60 * 1000;

/** 模型窗口：10 分钟内失败率超过 30%，或连续失败达到阈值，才算全不可用。 */
export const MODEL_WINDOW_MS = 10 * 60 * 1000;
export const MODEL_FAIL_RATE = 0.3;
export const MODEL_MIN_ATTEMPTS = 3;
export const MODEL_FAIL_REASONS = new Set(["model_timeout", "model_error", "model_unavailable"]);

/** 订单接口连续失败达到这个次数才开单。未配置不算失败。 */
export const ORDER_FAIL_STREAK = 3;

/**
 * 同一条入站后面出现超过一条 AI 或模板出站，就算重复回复。
 * 按会话序号走，不依赖 reply_to 字段，避免漏掉没写回复对象的出站。
 */
export function countDuplicateAiReplies(
  messages: Array<{ conversationId: string; direction: string; senderType: string; seq: number | bigint }>,
): number {
  const byConversation = new Map<string, typeof messages>();
  for (const row of messages) {
    const list = byConversation.get(row.conversationId) ?? [];
    list.push(row);
    byConversation.set(row.conversationId, list);
  }
  let duplicates = 0;
  for (const rows of byConversation.values()) {
    const ordered = [...rows].sort((a, b) => Number(a.seq) - Number(b.seq));
    let aiOuts = 0;
    for (const row of ordered) {
      if (row.direction === "in") {
        if (aiOuts > 1) duplicates += 1;
        aiOuts = 0;
        continue;
      }
      if (row.direction === "out" && (row.senderType === "ai" || row.senderType === "system_template")) {
        aiOuts += 1;
      }
    }
    if (aiOuts > 1) duplicates += 1;
  }
  return duplicates;
}

/** 重复回复率。没有 AI 接待过的入站时返回 0，不写成空。 */
export function duplicateReplyRate(duplicateInbounds: number, aiRepliedInbounds: number): number {
  if (aiRepliedInbounds <= 0) return 0;
  return duplicateInbounds / aiRepliedInbounds;
}

/**
 * 只统计真正的模型调用。model_unconfigured、转人工词、缺价目表不算模型挂了。
 * 10 分钟内至少 3 次，失败率超过 30%，或最近连续 3 次都是超时。
 */
export function shouldOpenModelUnavailable(input: {
  runs: Array<{ status: string; reason: string; createdAt: Date }>;
  now: Date;
}): boolean {
  const since = input.now.getTime() - MODEL_WINDOW_MS;
  const attempts = input.runs
    .filter((row) => row.createdAt.getTime() >= since && (MODEL_FAIL_REASONS.has(row.reason) || row.reason === "model"))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (attempts.length >= MODEL_MIN_ATTEMPTS) {
    const failed = attempts.filter((row) => MODEL_FAIL_REASONS.has(row.reason) || row.status === "failed");
    if (failed.length / attempts.length > MODEL_FAIL_RATE) return true;
  }
  const recent = [...input.runs]
    .filter((row) => MODEL_FAIL_REASONS.has(row.reason) || row.reason === "model")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MODEL_MIN_ATTEMPTS);
  return recent.length >= MODEL_MIN_ATTEMPTS && recent.every((row) => row.reason === "model_timeout");
}

/** 人工暂停和风控暂停的账号不按积压开单，影子期留下的待发送不算。 */
export function shouldOpenQueueBacklog(input: {
  automationStatus: string;
  pendingCount: number;
  oldestPendingAt: Date | null;
  now: Date;
}): boolean {
  if (input.automationStatus !== "active") return false;
  if (input.pendingCount > QUEUE_BACKLOG_COUNT) return true;
  if (!input.oldestPendingAt) return false;
  return input.now.getTime() - input.oldestPendingAt.getTime() >= QUEUE_BACKLOG_AGE_MS;
}

/** 连续失败达到阈值才开。中间有一次成功就清零。 */
export function shouldOpenOrderApiDown(consecutiveFailures: number): boolean {
  return consecutiveFailures >= ORDER_FAIL_STREAK;
}
