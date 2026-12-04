/** 已发布词表才参与判断。价格和时效不放进这张表，它们另有结构化检查。 */
/** 「人呢」「在吗」是催促唠嗑，不算转人工。明确要人用「人工」「转人工」。 */
export const DEFAULT_HANDOVER_WORDS = ["投诉", "赔偿", "退款", "补偿", "改价", "人工"];

/** 丢掉过短和重复的词。一个字太容易误伤。 */
export function normalizeHandoverWords(words: string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of words) {
    const word = raw.trim();
    if (word.length < 2 || seen.has(word)) continue;
    seen.add(word);
    if (kept.length < 80) kept.push(word);
  }
  return kept;
}

export function handoverWordsMatch(text: string, words: string[]): boolean {
  const body = text.trim();
  return normalizeHandoverWords(words).some((word) => body.includes(word));
}

/**
 * 发布前的固定例句。赔偿和转人工必须命中。
 * 多少钱、几天能好必须不命中，避免词表把价格和时效问题提前吃掉。
 */
export function handoverPublishErrors(words: string[]): string[] {
  const list = normalizeHandoverWords(words);
  const errors: string[] = [];
  if (list.length === 0) errors.push("词表是空的");
  if (!handoverWordsMatch("我要赔偿", list)) errors.push("「我要赔偿」必须能转人工");
  if (!handoverWordsMatch("转人工", list)) errors.push("「转人工」必须能转人工");
  if (handoverWordsMatch("多少钱", list)) errors.push("「多少钱」不能写进转人工词表");
  if (handoverWordsMatch("几天能好", list)) errors.push("「几天能好」不能写进转人工词表");
  return errors;
}
