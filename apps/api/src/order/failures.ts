/** 进程内记下每个品牌连续失败次数。一次成功就清零。重启后从 0 再计。 */
const streaks = new Map<string, number>();

export function recordOrderApiFailure(brandId: string): number {
  const next = (streaks.get(brandId) ?? 0) + 1;
  streaks.set(brandId, next);
  return next;
}

export function recordOrderApiSuccess(brandId: string): void {
  streaks.set(brandId, 0);
}

export function orderApiFailureStreak(brandId: string): number {
  return streaks.get(brandId) ?? 0;
}

/** 测试结束后清掉，避免串到别的用例。 */
export function resetOrderApiFailures(brandId?: string): void {
  if (brandId) streaks.delete(brandId);
  else streaks.clear();
}
