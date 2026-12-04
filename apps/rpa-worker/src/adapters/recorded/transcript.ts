/**
 * 录制平台入库：没有平台消息号时按昵称+方向+正文做稳定编号。
 * 身份一律 nickname_only，不能与美团/抖音同名合并。
 */
import { createHash } from "node:crypto";
import type { AiReplyAudience } from "@aic/contracts";
import { replyNameListed } from "@aic/contracts";
import type { IngressDraft } from "../meituan/transcript";

export interface RecordedBubble {
  side: "left" | "right" | "unknown";
  text: string;
}

export function recordedMessageId(parts: {
  platform: string;
  customer: string;
  side: string;
  text: string;
  occurrence: number;
}): string {
  const raw = [parts.platform, parts.customer, parts.side, parts.text, String(parts.occurrence)].join("|");
  return `rec:${createHash("sha256").update(raw).digest("hex").slice(0, 24)}`;
}

export function recordedIngressItems(input: {
  platformCode: string;
  customer: string;
  bubbles: RecordedBubble[];
  now: Date;
}): IngressDraft[] {
  const customer = input.customer.trim();
  if (!customer) return [];
  const usable = input.bubbles
    .map((bubble) => ({ ...bubble, text: bubble.text.replace(/\s+/g, " ").trim() }))
    .filter((bubble) => bubble.text.length > 0);
  const seen = new Map<string, number>();
  const items: IngressDraft[] = [];
  usable.forEach((bubble) => {
    const side = bubble.side === "unknown" ? "left" : bubble.side;
    const key = `${side}|${bubble.text}`;
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    const messageId = recordedMessageId({
      platform: input.platformCode,
      customer,
      side,
      text: bubble.text,
      occurrence,
    });
    const inbound = side !== "right";
    items.push({
      clientItemId: messageId,
      platformMessageId: messageId,
      platformConversationKey: `nick:${customer}`,
      platformCustomerKey: `nick:${customer}`,
      identityLevel: "nickname_only",
      nickname: customer,
      direction: inbound ? "in" : "out",
      senderType: inbound ? "customer" : "human",
      messageType: /订单编号|订单号/.test(bubble.text) ? "order_card" : "text",
      contentText: bubble.text.slice(0, 2000),
      receivedAt: input.now.toISOString(),
    });
  });
  return items;
}

export function nextRecordedOpen(input: {
  rows: { name: string }[];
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
    if (input.audience === "whitelist" && !replyNameListed(input.names, name)) return false;
    return true;
  });
  return target?.name.trim() ?? null;
}
