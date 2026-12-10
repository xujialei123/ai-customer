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
  /** 气泡内容图（非头像）。有图无字时按 image 入库。 */
  mediaUrl?: string;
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
  messageType: "text" | "order_card" | "image";
  contentText: string;
  receivedAt: string;
  mediaUrl?: string;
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

export type MeituanOpenSkip =
  | { open: string }
  | { open: null; reason: string; pending: string[] };

/**
 * 当前屏要不要点开下一位。
 * 当前会话仍有待回复时先不切（消息已入库也等处理完），避免两人来回抢。
 * 当前清空后，再点下一位；冷却只挡连点过快。
 * 同名也点：优先点带「待回复」的那一行（见 openMeituanSession）。
 */
export function nextMeituanOpen(input: {
  rows: { name: string; unread: number; pendingReply: boolean }[];
  openCustomer: string;
  audience: AiReplyAudience;
  names: string[];
  now: number;
  lastOpenAt: number;
  cooldownMs: number;
  /** 当前会话入站已进过云端（含本轮新采或历史重复）；与待回复一起决定先不切。 */
  currentIngested?: boolean;
}): string | null {
  return decideMeituanOpen(input).open;
}

/** 带原因，方便日志看出是白名单没命中还是冷却。 */
export function decideMeituanOpen(input: {
  rows: { name: string; unread: number; pendingReply: boolean }[];
  openCustomer: string;
  audience: AiReplyAudience;
  names: string[];
  now: number;
  lastOpenAt: number;
  cooldownMs: number;
  currentIngested?: boolean;
}): MeituanOpenSkip {
  const pending = input.rows
    .filter((row) => row.name.trim() && (row.unread > 0 || row.pendingReply))
    .map((row) => row.name.trim());
  const openCustomer = input.openCustomer.trim();
  const currentStillPending = Boolean(
    openCustomer && pending.some((name) => name === openCustomer),
  );
  // 当前还有待回复且已经入库：先等本会话处理完，再切下一位，避免 A/B 来回切。
  if (currentStillPending && input.currentIngested) {
    return {
      open: null,
      reason: `当前 ${openCustomer} 待回复已入库，先处理完再切`,
      pending,
    };
  }
  let blockedWhitelist = false;
  let blockedCurrent = false;
  let nextName: string | null = null;
  for (const row of input.rows) {
    const name = row.name.trim();
    if (!name) continue;
    if (row.unread <= 0 && !row.pendingReply) continue;
    if (name === openCustomer) {
      blockedCurrent = true;
      continue;
    }
    if (input.audience === "whitelist" && !replyNameListed(input.names, name)) {
      blockedWhitelist = true;
      continue;
    }
    nextName = name;
    break;
  }
  // 有可切的下一位才看冷却；当前会话自己待回复不占用「切人」冷却。
  if (nextName && input.now - input.lastOpenAt < input.cooldownMs) {
    return {
      open: null,
      reason: `冷却中还剩约 ${Math.ceil((input.cooldownMs - (input.now - input.lastOpenAt)) / 1000)} 秒，下一位 ${nextName}`,
      pending,
    };
  }
  if (nextName) return { open: nextName, pending };
  if (blockedCurrent && pending.every((name) => name === openCustomer)) {
    return { open: null, reason: `当前已在 ${openCustomer || "该会话"}，无需再点`, pending };
  }
  // 当前已是白名单会话时，不要用「不在白名单」吓人——多半是旁边还有名单外待回复。
  if (blockedCurrent && openCustomer) {
    const extras = pending.filter((name) => name !== openCustomer);
    if (extras.length > 0 && blockedWhitelist) {
      return {
        open: null,
        reason: `当前已在 ${openCustomer}；其余待回复不在白名单或不点`,
        pending,
      };
    }
    return { open: null, reason: `当前已在 ${openCustomer}，无需再点`, pending };
  }
  if (blockedWhitelist) {
    return { open: null, reason: "待回复不在白名单", pending };
  }
  return { open: null, reason: "没有可点的未读/待回复", pending };
}

/** 只保留有正文或内容图、且有消息编号的气泡，并按气泡上的时间从旧到新排。 */
export function meituanIngressItems(input: {
  bubbles: VisibleBubble[];
  now: Date;
  /** 气泡昵称为空时用列表点开的昵称，避免整段被判「无左侧顾客」而丢弃。 */
  fallbackNickname?: string;
}): IngressDraft[] {
  const usable = input.bubbles.filter((bubble) => {
    if (!bubble.messageId || bubble.messageId.startsWith("sep_")) return false;
    const text = normalizeBubbleText(bubble.text);
    const media = (bubble.mediaUrl || "").trim();
    return text.length > 0 || media.length > 0;
  });
  const leftNames = new Set(usable.filter((bubble) => bubble.side === "left").map((bubble) => bubble.nickname.trim()).filter(Boolean));
  const fallback = (input.fallbackNickname || "").trim();
  let customerName = "";
  if (leftNames.size === 1) customerName = [...leftNames][0];
  else if (leftNames.size === 0 && fallback) customerName = fallback;
  else return [];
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
    const mediaUrl = (entry.bubble.mediaUrl || "").trim() || undefined;
    const inbound = entry.bubble.side === "left";
    let messageType: IngressDraft["messageType"] = "text";
    if (/订单编号|订单号/.test(text)) messageType = "order_card";
    else if (!text && mediaUrl) messageType = "image";
    items.push({
      clientItemId: entry.bubble.messageId,
      platformMessageId: entry.bubble.messageId,
      platformConversationKey: identity.conversationKey,
      platformCustomerKey: identity.key,
      identityLevel: identity.level,
      nickname: customerName,
      direction: inbound ? "in" : "out",
      senderType: inbound ? "customer" : "human",
      messageType,
      contentText: (text || (mediaUrl ? "【图片】" : "")).slice(0, 2000),
      receivedAt: entry.at.toISOString(),
      mediaUrl,
    });
  }
  return items;
}

/** 从气泡 DOM 候选图里挑内容图，排除头像与 data URI。可供单测。 */
export function pickBubbleMediaUrl(input: {
  imageSrcs: string[];
  avatarUrl?: string;
}): string {
  const avatar = (input.avatarUrl || "").trim();
  for (const raw of input.imageSrcs) {
    const src = raw.trim();
    if (!src || src.startsWith("data:")) continue;
    if (avatar && src === avatar) continue;
    if (/\/avatar\//i.test(src)) continue;
    if (!/^https?:\/\//i.test(src)) continue;
    return src;
  }
  return "";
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
