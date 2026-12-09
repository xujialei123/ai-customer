/**
 * 建议链路的会话上下文。在线回复用原文，不用摘要顶替最近窗口。
 * 架构：最近窗口用原文；客户原文包在分隔符内。
 *
 * 不用 multi-turn 的 assistant 角色塞「人工客服」原文：模型会接着模仿人工测试短句（如 z/b）。
 * 改成一份标注好的对话记录，再要求只答最后一句顾客话。
 */

export const CHAT_CONTEXT_MAX_MESSAGES = 60;
export const CHAT_CONTEXT_MAX_CHARS = 16_000;
/** 本会话滚动摘要：每隔多少条新消息刷新一次（架构 11.4）。 */
export const CONTEXT_SUMMARY_EVERY_N = 30;
export const CONTEXT_SUMMARY_MAX_CHARS = 2_000;

const CUSTOMER_OPEN = "<<<CUSTOMER_MESSAGE>>>";
const CUSTOMER_CLOSE = "<<<END_CUSTOMER_MESSAGE>>>";
const SUMMARY_LABEL = "更早会话摘要（机器生成，仅供背景；订单以本轮查单为准）";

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

/**
 * 是否该刷新本会话滚动摘要。
 * thruSeq 为空时从 0 起算；每累计 everyN 条新消息触发一次。
 */
export function shouldRefreshContextSummary(input: {
  lastSeq: number | bigint;
  thruSeq?: number | bigint | null;
  everyN?: number;
  force?: boolean;
}): boolean {
  if (input.force) return Number(input.lastSeq) > 0;
  const everyN = input.everyN ?? CONTEXT_SUMMARY_EVERY_N;
  if (everyN <= 0) return false;
  const last = Number(input.lastSeq);
  const thru = Number(input.thruSeq ?? 0);
  if (last <= thru) return false;
  return last - thru >= everyN;
}

/** 把入库消息收成单条 user 对话记录。按 seq 升序；超限砍最老的。摘要只铺更早背景，不顶替最近原文。 */
export function buildSuggestChatMessages(input: {
  rows: RawChatMessage[];
  maxMessages?: number;
  maxChars?: number;
  /** 更早历史的机器摘要；不得当作订单事实。 */
  earlierSummary?: string | null;
}): ChatContextMessage[] {
  const maxMessages = input.maxMessages ?? CHAT_CONTEXT_MAX_MESSAGES;
  const maxChars = input.maxChars ?? CHAT_CONTEXT_MAX_CHARS;
  const ordered = [...input.rows]
    .filter((row) => (row.contentText ?? "").trim())
    .sort((left, right) => Number(left.seq) - Number(right.seq))
    .map((row) => toLabeledLine(row))
    .filter((row): row is LabeledLine => row !== null);
  const earlier = formatEarlierSummary(input.earlierSummary);
  if (ordered.length === 0) {
    if (!earlier) return [];
    return [
      {
        role: "user",
        content: `${earlier}\n\n请根据上面的会话摘要写一句客服回复。不要模仿人工客服的测试短句；订单状态以本轮查单为准。`,
      },
    ];
  }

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
  const prefix = earlier ? `${earlier}\n\n` : "";

  return [{ role: "user", content: `${prefix}本会话最近原文：\n${body}\n\n${ask}` }];
}

/** 摘要写入前的系统说明；禁止订单结论与平台名。 */
export function contextSummarySystemPrompt(): string {
  return [
    "你是客服会话摘要助手。根据给定的本会话对话片段，用中文写一段简短滚动摘要。",
    "只记：顾客诉求、已答复要点、待办/待确认事项。",
    "禁止写入或推断：退款、赔偿、改价金额；订单状态结论；洗衣单号金额时效的定论。",
    "禁止出现「美团」「抖音」「点评」等平台名；可用「线上渠道」。",
    `全文不超过 ${CONTEXT_SUMMARY_MAX_CHARS} 字。不要列表套列表，不要客套开场。`,
  ].join("\n");
}

/** 组装摘要模型的用户侧输入。 */
export function buildContextSummaryUserPrompt(input: {
  previousSummary?: string | null;
  newLines: string[];
}): string {
  const prev = input.previousSummary?.trim();
  const chunk = input.newLines.map((line) => line.trim()).filter(Boolean).join("\n");
  if (prev) {
    return `已有摘要：\n${prev}\n\n本段新增对话：\n${chunk || "（无）"}\n\n请输出合并后的新摘要全文。`;
  }
  return `本段对话：\n${chunk || "（无）"}\n\n请输出摘要全文。`;
}

function formatEarlierSummary(raw?: string | null): string {
  const text = raw?.trim();
  if (!text) return "";
  return `${SUMMARY_LABEL}：\n${trimToChars(text, CONTEXT_SUMMARY_MAX_CHARS)}`;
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
