import type { DailyEvent } from "./daily";

/** 只有人工绑定、订单绑定、商品绑定才进门店报表。账号默认提示不算。 */
export const RELIABLE_STORE_BINDS = new Set(["manual", "order", "product"]);

export interface StoreCounts {
  consult_customers: number;
  conversations: number;
  inbound_messages: number;
  ai_served_customers: number;
  human_served_customers: number;
  complaint_customers: number;
  order_consult_customers: number;
}

export interface StoreRollup {
  store_id: string | null;
  counts: StoreCounts;
}

function customerKey(event: DailyEvent): string | null {
  if (!event.platformCode || !event.platformAccountId || !event.platformCustomerKey) return null;
  return `${event.platformCode}\u0000${event.platformAccountId}\u0000${event.platformCustomerKey}`;
}

function emptyCounts(): StoreCounts {
  return {
    consult_customers: 0,
    conversations: 0,
    inbound_messages: 0,
    ai_served_customers: 0,
    human_served_customers: 0,
    complaint_customers: 0,
    order_consult_customers: 0,
  };
}

function rollupStoreEvents(events: DailyEvent[]): StoreCounts {
  const consult = new Set<string>();
  const conversations = new Set<string>();
  const aiServed = new Set<string>();
  const humanServed = new Set<string>();
  const complaints = new Set<string>();
  const orders = new Set<string>();
  let inbound = 0;
  for (const event of events) {
    const key = customerKey(event);
    if (event.conversationId) conversations.add(event.conversationId);
    if (event.eventName === "message.inbound.accepted") {
      inbound += 1;
      if (key && event.identityStatus !== "provisional") consult.add(key);
    } else if (event.eventName === "message.outbound.sent" && key && event.identityStatus !== "provisional") {
      const sender = senderType(event);
      if (sender === "ai") aiServed.add(key);
      if (sender === "human") humanServed.add(key);
    } else if (event.eventName === "complaint.marked" && key) {
      complaints.add(key);
    } else if (event.eventName === "order.query.completed" && key) {
      orders.add(key);
    }
  }
  return {
    consult_customers: consult.size,
    conversations: conversations.size,
    inbound_messages: inbound,
    ai_served_customers: aiServed.size,
    human_served_customers: humanServed.size,
    complaint_customers: complaints.size,
    order_consult_customers: orders.size,
  };
}

function senderType(event: DailyEvent): string | null {
  const payload = event.payload;
  if (!payload || typeof payload !== "object") return null;
  const sender = (payload as { sender_type?: unknown }).sender_type;
  return typeof sender === "string" ? sender : null;
}

/**
 * 可靠绑定的门店一行一个。其余进「未归属」。
 * hint 和 none 都不进门店行。
 */
export function rollupByStore(events: DailyEvent[]): { attributed: StoreRollup[]; unattributed: StoreCounts; coverage: number | null } {
  const attributedEvents: DailyEvent[] = [];
  const unattributedEvents: DailyEvent[] = [];
  for (const event of events) {
    if (event.storeId && event.storeBindSource && RELIABLE_STORE_BINDS.has(event.storeBindSource)) {
      attributedEvents.push(event);
    } else {
      unattributedEvents.push(event);
    }
  }
  const groups = new Map<string, DailyEvent[]>();
  for (const event of attributedEvents) {
    const id = event.storeId!;
    const list = groups.get(id) ?? [];
    list.push(event);
    groups.set(id, list);
  }
  const attributed = [...groups.keys()].sort().map((store_id) => ({
    store_id,
    counts: rollupStoreEvents(groups.get(store_id) ?? []),
  }));
  const unattributed = unattributedEvents.length === 0 && attributedEvents.length === 0
    ? emptyCounts()
    : rollupStoreEvents(unattributedEvents);
  const attributedConsult = attributed.reduce((sum, row) => sum + row.counts.consult_customers, 0);
  const totalConsult = attributedConsult + unattributed.consult_customers;
  return {
    attributed,
    unattributed,
    coverage: totalConsult === 0 ? null : attributedConsult / totalConsult,
  };
}
