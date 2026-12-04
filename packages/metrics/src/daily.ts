/**
 * 从当天的业务事件做集合统计。
 * 未确认身份单独计数，不进正式咨询人数。没有咨询时转人工率为空，不写成 0%。
 * 平均首次响应：每个会话当天第一轮入站到其后第一条成功出站的秒数。没有回复的不进平均。
 */
export interface DailyEvent {
  eventName: string;
  platformCode: string | null;
  platformAccountId: string | null;
  platformCustomerKey: string | null;
  identityStatus: string | null;
  conversationId?: string | null;
  occurredAt?: Date | string | null;
  storeId?: string | null;
  storeBindSource?: string | null;
  agentUserId?: string | null;
  payload?: unknown;
}

export interface DailyCounts {
  consult_customers: number;
  unconfirmed_consults: number;
  conversations_created: number;
  inbound_messages: number;
  takeover_customers: number;
  handover_rate: number | null;
  avg_first_response_seconds: number | null;
  ai_replies: number;
  human_replies: number;
  knowledge_hits: number;
  knowledge_searches: number;
  knowledge_hit_rate: number | null;
}

export const METRIC_SCHEMA_VERSION = 1;

function customerKey(event: DailyEvent): string | null {
  if (!event.platformCode || !event.platformAccountId || !event.platformCustomerKey) return null;
  return `${event.platformCode}\u0000${event.platformAccountId}\u0000${event.platformCustomerKey}`;
}

function occurredTime(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** 按会话取第一轮入站后的第一条成功出站，再平均。没有回复的会话不进平均。 */
export function averageFirstResponseSeconds(events: DailyEvent[]): number | null {
  const byConversation = new Map<string, DailyEvent[]>();
  for (const event of events) {
    if (!event.conversationId) continue;
    if (event.eventName !== "message.inbound.accepted" && event.eventName !== "message.outbound.sent") continue;
    const list = byConversation.get(event.conversationId) ?? [];
    list.push(event);
    byConversation.set(event.conversationId, list);
  }
  const samples: number[] = [];
  for (const rows of byConversation.values()) {
    const ordered = [...rows].sort((a, b) => (occurredTime(a.occurredAt) ?? 0) - (occurredTime(b.occurredAt) ?? 0));
    const firstIn = ordered.find((row) => row.eventName === "message.inbound.accepted");
    if (!firstIn) continue;
    const inAt = occurredTime(firstIn.occurredAt);
    if (inAt === null) continue;
    const firstOut = ordered.find((row) => row.eventName === "message.outbound.sent" && (occurredTime(row.occurredAt) ?? 0) >= inAt);
    const outAt = firstOut ? occurredTime(firstOut.occurredAt) : null;
    if (outAt === null) continue;
    samples.push((outAt - inAt) / 1000);
  }
  if (samples.length === 0) return null;
  const sum = samples.reduce((total, item) => total + item, 0);
  return Math.round((sum / samples.length) * 10) / 10;
}

/** 同一客户当天多条入站只算一人。转人工率的分母是已确认咨询人数。 */
export function rollupDaily(events: DailyEvent[]): DailyCounts {
  const confirmed = new Set<string>();
  const provisional = new Set<string>();
  const takeovers = new Set<string>();
  let conversationsCreated = 0;
  let inboundMessages = 0;
  let aiReplies = 0;
  let humanReplies = 0;
  let knowledgeHits = 0;
  let knowledgeSearches = 0;
  for (const event of events) {
    const key = customerKey(event);
    if (event.eventName === "message.inbound.accepted") {
      inboundMessages += 1;
      if (!key) continue;
      if (event.identityStatus === "provisional") provisional.add(key);
      else confirmed.add(key);
    } else if (event.eventName === "conversation.created") {
      conversationsCreated += 1;
    } else if (event.eventName === "takeover.created" && key && event.identityStatus !== "provisional") {
      takeovers.add(key);
    } else if (event.eventName === "message.outbound.sent") {
      const sender = payloadSender(event);
      if (sender === "ai") aiReplies += 1;
      if (sender === "human") humanReplies += 1;
    } else if (event.eventName === "knowledge.search.completed") {
      knowledgeSearches += 1;
      if (payloadHit(event)) knowledgeHits += 1;
    }
  }
  return {
    consult_customers: confirmed.size,
    unconfirmed_consults: provisional.size,
    conversations_created: conversationsCreated,
    inbound_messages: inboundMessages,
    takeover_customers: takeovers.size,
    handover_rate: confirmed.size === 0 ? null : takeovers.size / confirmed.size,
    avg_first_response_seconds: averageFirstResponseSeconds(events),
    ai_replies: aiReplies,
    human_replies: humanReplies,
    knowledge_hits: knowledgeHits,
    knowledge_searches: knowledgeSearches,
    knowledge_hit_rate: knowledgeSearches === 0 ? null : knowledgeHits / knowledgeSearches,
  };
}

function payloadSender(event: DailyEvent): string | null {
  if (!event.payload || typeof event.payload !== "object") return null;
  const sender = (event.payload as { sender_type?: unknown }).sender_type;
  return typeof sender === "string" ? sender : null;
}

function payloadHit(event: DailyEvent): boolean {
  if (!event.payload || typeof event.payload !== "object") return false;
  return (event.payload as { hit?: unknown }).hit === true;
}

/** 按平台分开算。没有事件的平台不补 0，避免看起来像已经统计过。 */
export function rollupByPlatform(events: DailyEvent[]): { platform_code: string; counts: DailyCounts }[] {
  const groups = new Map<string, DailyEvent[]>();
  for (const event of events) {
    const code = event.platformCode || "unknown";
    const list = groups.get(code) ?? [];
    list.push(event);
    groups.set(code, list);
  }
  return [...groups.keys()].sort().map((platform_code) => ({ platform_code, counts: rollupDaily(groups.get(platform_code) ?? []) }));
}
