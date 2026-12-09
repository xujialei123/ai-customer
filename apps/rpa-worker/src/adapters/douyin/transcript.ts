/**
 * 把抖音当前打开的会话收成可以入库的消息。
 * 气泡上没有 data-msg-id。编号用顾客、方向、气泡时间和正文拼出来，同一屏重复正文按出现次序区分。
 * 没有稳定用户号，只能按昵称暂记，不能和美团的同名顾客并成一个人，也不能查单。
 */
import { createHash } from "node:crypto";
import type { AiReplyAudience } from "@aic/contracts";
import { replyNameListed } from "@aic/contracts";
import type { IngressDraft } from "../meituan/transcript";
import { isDouyinListNoise } from "../../read-pages";

export interface DouyinBubble {
  side: "left" | "right";
  text: string;
  timeText: string;
  mediaUrl?: string;
}

/** 页面没有平台消息号时，用内容做稳定编号。滚动换了一批气泡后，相同正文的次序可能变，所以不主动来回滚动。 */
export function douyinMessageId(parts: {
  customer: string;
  side: string;
  timeText: string;
  text: string;
  occurrence: number;
  mediaUrl?: string;
}): string {
  const raw = [parts.customer, parts.side, parts.timeText, parts.text, parts.mediaUrl ?? "", String(parts.occurrence)].join("|");
  return `dy:${createHash("sha256").update(raw).digest("hex").slice(0, 24)}`;
}

/**
 * 只收当前选中顾客的气泡。选中的是平台通知，或正文是撤回提示，都不入库。
 * 右侧是商家历史消息，记成人工已发出，不是本系统发送。
 */
export function douyinIngressItems(input: {
  customer: string;
  bubbles: DouyinBubble[];
  now: Date;
}): IngressDraft[] {
  const customer = input.customer.trim();
  if (!customer || isDouyinListNoise(customer)) return [];
  const usable = input.bubbles
    .map((bubble) => ({
      ...bubble,
      text: bubble.text.replace(/\s+/g, " ").trim(),
      mediaUrl: (bubble.mediaUrl || "").trim(),
    }))
    .filter((bubble) => (bubble.text || bubble.mediaUrl) && !bubble.text.includes("该消息已被撤回"));
  const seen = new Map<string, number>();
  const staged: { item: IngressDraft; index: number }[] = [];
  usable.forEach((bubble, index) => {
    const key = `${bubble.side}|${bubble.timeText}|${bubble.text}|${bubble.mediaUrl}`;
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    const messageId = douyinMessageId({
      customer,
      side: bubble.side,
      timeText: bubble.timeText,
      text: bubble.text,
      mediaUrl: bubble.mediaUrl,
      occurrence,
    });
    const inbound = bubble.side === "left";
    let messageType: IngressDraft["messageType"] = "text";
    if (/订单编号|订单号/.test(bubble.text)) messageType = "order_card";
    else if (!bubble.text && bubble.mediaUrl) messageType = "image";
    staged.push({
      index,
      item: {
        clientItemId: messageId,
        platformMessageId: messageId,
        platformConversationKey: `nick:${customer}`,
        platformCustomerKey: `nick:${customer}`,
        identityLevel: "nickname_only",
        nickname: customer,
        direction: inbound ? "in" : "out",
        senderType: inbound ? "customer" : "human",
        messageType,
        contentText: (bubble.text || (bubble.mediaUrl ? "【图片】" : "")).slice(0, 2000),
        receivedAt: receivedAtFromDouyin(bubble.timeText, input.now).toISOString(),
        mediaUrl: bubble.mediaUrl || undefined,
      },
    });
  });
  return staged
    .sort((a, b) => a.item.receivedAt.localeCompare(b.item.receivedAt) || a.index - b.index)
    .map((entry) => entry.item);
}

/** 同名只跳过撞名目标；冷却没到、不是白名单、没有未读，也不点。 */
export function nextDouyinOpen(input: {
  rows: { name: string; unread: number; pendingReply: boolean }[];
  openCustomer: string;
  audience: AiReplyAudience;
  names: string[];
  now: number;
  lastOpenAt: number;
  cooldownMs: number;
}): string | null {
  if (input.now - input.lastOpenAt < input.cooldownMs) return null;
  const counts = new Map<string, number>();
  for (const row of input.rows) {
    const name = row.name.trim();
    if (!name || isDouyinListNoise(name)) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const target = input.rows.find((row) => {
    const name = row.name.trim();
    if (!name || isDouyinListNoise(name) || name === input.openCustomer) return false;
    if ((counts.get(name) ?? 0) > 1) return false;
    if (row.unread <= 0 && !row.pendingReply) return false;
    if (input.audience === "whitelist" && !replyNameListed(input.names, name)) return false;
    return true;
  });
  return target?.name.trim() ?? null;
}

/** 「11 月 5 日 下午 4:06」按上海时间解析。解析不了就用读取时刻，保证顺序仍由气泡先后决定。 */
export function receivedAtFromDouyin(timeText: string, now: Date): Date {
  const match = timeText.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(上午|下午))?\s*(\d{1,2}):(\d{2})/);
  if (!match) return now;
  let hour = Number(match[4]);
  if (match[3] === "下午" && hour < 12) hour += 12;
  if (match[3] === "上午" && hour === 12) hour = 0;
  const year = now.getFullYear();
  const at = shanghaiDate(year, Number(match[1]), Number(match[2]), hour, Number(match[5]));
  if (at.getTime() - now.getTime() > 24 * 60 * 60 * 1000) {
    return shanghaiDate(year - 1, Number(match[1]), Number(match[2]), hour, Number(match[5]));
  }
  return at;
}

function shanghaiDate(year: number, month: number, day: number, hour: number, minute: number): Date {
  const pad = (value: number) => String(value).padStart(2, "0");
  return new Date(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+08:00`);
}
