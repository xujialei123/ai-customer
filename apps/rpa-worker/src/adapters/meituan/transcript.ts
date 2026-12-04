/**
 * 把美团当前打开的会话收成可以入库的消息。
 * 气泡上的 data-msg-id 是平台消息编号，重复读取同一条不会变成新消息。
 * 这里不决定要不要发送。
 */
import type { AiReplyAudience } from "@aic/contracts";
import { replyNameListed } from "@aic/contracts";

export interface VisibleBubble {
  messageId: string;
  side: "left" | "right";
  nickname: string;
  timeText: string;
  text: string;
  avatarUrl: string;
}

export interface IngressDraft {
  clientItemId: string;
  platformMessageId: string;
  platformConversationKey: string;
  platformCustomerKey: string;
  identityLevel: "strong" | "nickname_only";
  nickname: string;
  direction: "in" | "out";
  senderType: "customer" | "human";
  messageType: "text" | "order_card";
  contentText: string;
  receivedAt: string;
}

/** 左侧顾客头像路径里的 u 开头编号是平台用户号。没有它时只能按昵称暂记，不能当成已确认客户。 */
export function customerIdentity(avatarUrl: string, nickname: string): {
  key: string;
  level: "strong" | "nickname_only";
  conversationKey: string;
} {
  const match = avatarUrl.match(/\/avatar\/(u[0-9a-z]+)/i);
  if (match) {
    const key = `mt-user:${match[1]}`;
    return { key, level: "strong", conversationKey: key };
  }
  const key = `nick:${nickname.trim()}`;
  return { key, level: "nickname_only", conversationKey: key };
}

/**
 * 当前屏要不要点开下一位。
 * 同一屏有同名时谁都不点。冷却没到也不点，避免每轮都把正在看的会话抢走。
 */
export function nextMeituanOpen(input: {
  rows: { name: string; unread: number; pendingReply: boolean }[];
  openCustomer: string;
  audience: AiReplyAudience;
  names: string[];
  now: number;
  lastOpenAt: number;
  cooldownMs: number;
}): string | null {
  if (input.now - input.lastOpenAt < input.cooldownMs) return null;
  const seen = new Set<string>();
  for (const row of input.rows) {
    const name = row.name.trim();
    if (!name) continue;
    if (seen.has(name)) return null;
    seen.add(name);
  }
  const target = input.rows.find((row) => {
    const name = row.name.trim();
    if (!name || name === input.openCustomer) return false;
    if (row.unread <= 0 && !row.pendingReply) return false;
    if (input.audience === "whitelist" && !replyNameListed(input.names, name)) return false;
    return true;
  });
  return target?.name.trim() ?? null;
}

/** 只保留有正文、有消息编号的气泡，并按气泡上的时间从旧到新排。 */
export function meituanIngressItems(input: {
  bubbles: VisibleBubble[];
  now: Date;
}): IngressDraft[] {
  const usable = input.bubbles.filter((bubble) => {
    if (!bubble.messageId || bubble.messageId.startsWith("sep_")) return false;
    return normalizeBubbleText(bubble.text).length > 0;
  });
  const leftNames = new Set(usable.filter((bubble) => bubble.side === "left").map((bubble) => bubble.nickname.trim()).filter(Boolean));
  if (leftNames.size !== 1) return [];
  const customerName = [...leftNames][0];
  const avatar = usable.find((bubble) => bubble.side === "left" && bubble.avatarUrl)?.avatarUrl ?? "";
  const identity = customerIdentity(avatar, customerName);
  const seen = new Set<string>();
  const ordered = usable
    .map((bubble, index) => ({ bubble, index, at: receivedAtFromMeituan(bubble.timeText, input.now) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.index - b.index);
  const items: IngressDraft[] = [];
  for (const entry of ordered) {
    if (seen.has(entry.bubble.messageId)) continue;
    seen.add(entry.bubble.messageId);
    const text = normalizeBubbleText(entry.bubble.text);
    const inbound = entry.bubble.side === "left";
    items.push({
      clientItemId: entry.bubble.messageId,
      platformMessageId: entry.bubble.messageId,
      platformConversationKey: identity.conversationKey,
      platformCustomerKey: identity.key,
      identityLevel: identity.level,
      nickname: customerName,
      direction: inbound ? "in" : "out",
      senderType: inbound ? "customer" : "human",
      messageType: /订单编号|订单号/.test(text) ? "order_card" : "text",
      contentText: text.slice(0, 2000),
      receivedAt: entry.at.toISOString(),
    });
  }
  return items;
}

/** 气泡原文里的「已读」是回执，不是顾客说的话。 */
function normalizeBubbleText(raw: string): string {
  return raw.replace(/\s+/g, " ").replace(/(^|\s)已读\s*$/g, "").trim();
}

/** 美团气泡时间是上海时区。只有钟点时算今天，带「月日」时用今年，跨年的未来日期退回去年。 */
export function receivedAtFromMeituan(timeText: string, now: Date): Date {
  const text = timeText.trim();
  const clock = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!clock) return now;
  const hour = Number(clock[1]);
  const minute = Number(clock[2]);
  const second = Number(clock[3] ?? 0);
  const today = shanghaiParts(now);
  const dated = text.match(/(\d{1,2})月(\d{1,2})日/);
  let year = today.year;
  let month = dated ? Number(dated[1]) : today.month;
  let day = dated ? Number(dated[2]) : today.day;
  let at = shanghaiTime(year, month, day, hour, minute, second);
  if (dated && at.getTime() > now.getTime() + 86_400_000) {
    year -= 1;
    at = shanghaiTime(year, month, day, hour, minute, second);
  }
  return at;
}

function shanghaiParts(now: Date): { year: number; month: number; day: number } {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

function shanghaiTime(year: number, month: number, day: number, hour: number, minute: number, second: number): Date {
  return new Date(Date.UTC(year, month - 1, day, hour - 8, minute, second));
}
