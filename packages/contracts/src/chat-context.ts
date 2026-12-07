/**
 * 建议链路的会话上下文。在线回复用原文，不用摘要顶替最近窗口。
 * 架构：最近 20 条或约 4,000 汉字；客户原文包在分隔符内。
 *
 * 不用 multi-turn 的 assistant 角色塞「人工客服」原文：模型会接着模仿人工测试短句（如 z/b）。
 * 改成一份标注好的对话记录，再要求只答最后一句顾客话。
 */

export const CHAT_CONTEXT_MAX_MESSAGES = 20;
export const CHAT_CONTEXT_MAX_CHARS = 4_000;

const CUSTOMER_OPEN = "<<<CUSTOMER_MESSAGE>>>";
const CUSTOMER_CLOSE = "<<<END_CUSTOMER_MESSAGE>>>";

export type ChatContextRole = "user" | "assistant";

export interface ChatContextMessage {
  role: ChatContextRole;
  content: string;
}

export interface RawChatMessage {
  direction: string;
  senderType: string;
  contentText: string | null;
  seq: number | bigint;
}

type LabeledLine = { who: "顾客" | "AI" | "人工客服"; text: string };

/** 把入库消息收成单条 user 对话记录。按 seq 升序；超限砍最老的。 */
export function buildSuggestChatMessages(input: {
  rows: RawChatMessage[];
  maxMessages?: number;
  maxChars?: number;
}): ChatContextMessage[] {
  const maxMessages = input.maxMessages ?? CHAT_CONTEXT_MAX_MESSAGES;
  const maxChars = input.maxChars ?? CHAT_CONTEXT_MAX_CHARS;
  const ordered = [...input.rows]
    .filter((row) => (row.contentText ?? "").trim())
    .sort((left, right) => Number(left.seq) - Number(right.seq))
    .map((row) => toLabeledLine(row))
    .filter((row): row is LabeledLine => row !== null);
  if (ordered.length === 0) return [];

  let start = Math.max(0, ordered.length - maxMessages);
  let window = ordered.slice(start);
  while (window.length > 1 && countLineChars(window) > maxChars) {
    start += 1;
    window = ordered.slice(start);
  }
  if (window.length === 1 && countLineChars(window) > maxChars) {
    window = [{ who: window[0].who, text: trimToChars(window[0].text, maxChars) }];
  }

  const lastCustomer = [...window].reverse().find((line) => line.who === "顾客");
  const body = window
    .map((line) => {
      if (line.who === "顾客") return `顾客：${CUSTOMER_OPEN}\n${line.text}\n${CUSTOMER_CLOSE}`;
      return `${line.who}：${line.text}`;
    })
    .join("\n");
  const ask = lastCustomer
    ? `请只针对最后一句顾客消息写新的客服回复（最后一句是：${lastCustomer.text}）。不要复述、续写或模仿历史里「人工客服」的短句或测试内容；也不要照抄历史 AI 原句，除非它仍然正确回答了最后一句。`
    : "请根据上面的会话记录写一句客服回复。不要模仿人工客服的测试短句。";

  return [{ role: "user", content: `本会话最近原文：\n${body}\n\n${ask}` }];
}

/**
 * 模型是否在复读最近人工出站。命中则建议链路应丢弃该草稿。
 * 只挡短句精确相等，避免误伤正常长回复。
 */
export function isParrotingRecentHuman(input: {
  reply: string;
  rows: RawChatMessage[];
  lookback?: number;
}): boolean {
  const reply = input.reply.trim();
  if (!reply || [...reply].length > 40) return false;
  const humans = [...input.rows]
    .filter((row) => row.senderType === "human" && (row.contentText ?? "").trim())
    .sort((left, right) => Number(right.seq) - Number(left.seq))
    .slice(0, input.lookback ?? 8);
  return humans.some((row) => (row.contentText ?? "").trim() === reply);
}

function toLabeledLine(row: RawChatMessage): LabeledLine | null {
  const text = (row.contentText ?? "").trim();
  if (!text) return null;
  if (row.direction === "in" || row.senderType === "customer") return { who: "顾客", text };
  if (row.senderType === "ai" || row.senderType === "system_template") return { who: "AI", text };
  if (row.senderType === "human") return { who: "人工客服", text };
  return null;
}

function countLineChars(rows: LabeledLine[]): number {
  return rows.reduce((sum, row) => sum + [...row.text].length + row.who.length + 2, 0);
}

function trimToChars(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  return chars.slice(chars.length - max).join("");
}
