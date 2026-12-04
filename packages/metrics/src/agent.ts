import type { DailyEvent } from "./daily";
import { averageFirstResponseSeconds } from "./daily";

export interface AgentCounts {
  served_customers: number;
  served_conversations: number;
  reply_messages: number;
  takeover_claims: number;
  avg_first_response_seconds: number | null;
  complaint_handled: number;
  timeout_sessions: number;
  work_seconds: number;
}

export interface AgentRollup {
  agent_user_id: string;
  counts: AgentCounts;
}

function customerKey(event: DailyEvent): string | null {
  if (!event.platformCode || !event.platformAccountId || !event.platformCustomerKey) return null;
  return `${event.platformCode}\u0000${event.platformAccountId}\u0000${event.platformCustomerKey}`;
}

function senderType(event: DailyEvent): string | null {
  const payload = event.payload;
  if (!payload || typeof payload !== "object") return null;
  const sender = (payload as { sender_type?: unknown }).sender_type;
  return typeof sender === "string" ? sender : null;
}

/**
 * 只统计带客服编号的事件。人工出站看 outbound.sent，接管看 takeover.claimed。
 * 排行按接待人数降序，并列时按客服编号。
 */
export function rollupByAgent(events: DailyEvent[]): AgentRollup[] {
  const groups = new Map<string, DailyEvent[]>();
  for (const event of events) {
    if (!event.agentUserId) continue;
    const list = groups.get(event.agentUserId) ?? [];
    list.push(event);
    groups.set(event.agentUserId, list);
  }
  const rows = [...groups.entries()].map(([agent_user_id, agentEvents]) => {
    const customers = new Set<string>();
    const conversations = new Set<string>();
    let replies = 0;
    let claims = 0;
    let complaints = 0;
    const timeouts = new Set<string>();
    const responseEvents: DailyEvent[] = [];
    for (const event of agentEvents) {
      const key = customerKey(event);
      if (event.eventName === "message.outbound.sent" && senderType(event) === "human") {
        replies += 1;
        if (key && event.identityStatus !== "provisional") customers.add(key);
        if (event.conversationId) conversations.add(event.conversationId);
        responseEvents.push(event);
      } else if (event.eventName === "takeover.claimed") {
        claims += 1;
      } else if (event.eventName === "takeover.completed" && isComplaint(event)) {
        complaints += 1;
      } else if (event.eventName === "agent.response_timeout" && event.conversationId) {
        timeouts.add(event.conversationId);
      } else if (event.eventName === "message.inbound.accepted") {
        responseEvents.push(event);
      }
    }
    // 平均首次响应只看这个客服发出的出站，和同会话入站配对。
    const conversationIds = new Set(responseEvents.map((item) => item.conversationId).filter(Boolean) as string[]);
    const scoped = events.filter((item) => item.conversationId && conversationIds.has(item.conversationId) && (
      item.eventName === "message.inbound.accepted"
      || (item.eventName === "message.outbound.sent" && item.agentUserId === agent_user_id && senderType(item) === "human")
    ));
    return {
      agent_user_id,
      counts: {
        served_customers: customers.size,
        served_conversations: conversations.size,
        reply_messages: replies,
        takeover_claims: claims,
        avg_first_response_seconds: averageFirstResponseSeconds(scoped),
        complaint_handled: complaints,
        timeout_sessions: timeouts.size,
        work_seconds: 0,
      },
    };
  });
  return rows.sort((a, b) => b.counts.served_customers - a.counts.served_customers || a.counts.timeout_sessions - b.counts.timeout_sessions || a.agent_user_id.localeCompare(b.agent_user_id));
}

/** 把工时秒数补进客服行。没有状态日志时保持 0。 */
export function withWorkSeconds(rows: AgentRollup[], secondsByAgent: Map<string, number>): AgentRollup[] {
  return rows.map((row) => ({
    ...row,
    counts: { ...row.counts, work_seconds: secondsByAgent.get(row.agent_user_id) ?? 0 },
  }));
}

const COMPLAINT_REASONS = new Set(["complaint", "refund", "compensation", "damage", "loss"]);

function isComplaint(event: DailyEvent): boolean {
  if (!event.payload || typeof event.payload !== "object") return false;
  const reason = (event.payload as { reason_code?: unknown }).reason_code;
  return typeof reason === "string" && COMPLAINT_REASONS.has(reason);
}
