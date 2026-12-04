/** 工时只统计 online 和 busy。offline 段不计入。 */
export const WORK_PRESENCES = new Set(["online", "busy"]);

export interface PresenceSegment {
  presence: string;
  changedAt: Date;
}

/**
 * 从状态日志算某个时间窗内的在线秒数。
 * 最后一段若仍 online/busy，算到 windowEnd。
 */
export function workSecondsInWindow(
  logs: PresenceSegment[],
  windowStart: Date,
  windowEnd: Date,
  initialPresence = "offline",
): number {
  if (windowEnd.getTime() <= windowStart.getTime()) return 0;
  const ordered = [...logs].sort((a, b) => a.changedAt.getTime() - b.changedAt.getTime());
  let presence = initialPresence;
  let cursor = windowStart.getTime();
  let total = 0;
  for (const row of ordered) {
    const at = row.changedAt.getTime();
    if (at <= windowStart.getTime()) {
      presence = row.presence;
      continue;
    }
    const until = Math.min(at, windowEnd.getTime());
    if (WORK_PRESENCES.has(presence) && until > cursor) total += until - cursor;
    cursor = Math.max(cursor, until);
    presence = row.presence;
    if (cursor >= windowEnd.getTime()) break;
  }
  if (WORK_PRESENCES.has(presence) && windowEnd.getTime() > cursor) {
    total += windowEnd.getTime() - cursor;
  }
  return Math.floor(total / 1000);
}

/** 影子准确率。没有对照记录时返回空，不写成 0%。 */
export function shadowAccuracy(input: { adoptedTrue: number; adoptedFalse: number; pending: number }): {
  reviewed: number;
  adopted_rate: number | null;
  pending: number;
} {
  const reviewed = input.adoptedTrue + input.adoptedFalse;
  return {
    reviewed,
    adopted_rate: reviewed === 0 ? null : input.adoptedTrue / reviewed,
    pending: input.pending,
  };
}
