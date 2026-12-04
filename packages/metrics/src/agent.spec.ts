import assert from "node:assert/strict";
import test from "node:test";
import { rollupByAgent } from "./agent";

const base = {
  eventName: "message.outbound.sent",
  platformCode: "meituan",
  platformAccountId: "a",
  platformCustomerKey: "u1",
  identityStatus: "confirmed",
  conversationId: "c1",
  occurredAt: new Date("2026-11-28T01:01:00.000Z"),
  payload: { sender_type: "human" },
};

test("客服绩效按接待人数排序，没有客服编号的事件不算", () => {
  const rows = rollupByAgent([
    {
      ...base,
      eventName: "message.inbound.accepted",
      occurredAt: new Date("2026-11-28T01:00:00.000Z"),
      agentUserId: null,
      payload: undefined,
    },
    { ...base, agentUserId: "agent-b", platformCustomerKey: "u2", conversationId: "c2" },
    { ...base, agentUserId: "agent-a" },
    { ...base, agentUserId: "agent-a", eventName: "takeover.claimed", payload: {} },
    { ...base, agentUserId: null },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.agent_user_id, "agent-a");
  assert.equal(rows[0]?.counts.served_customers, 1);
  assert.equal(rows[0]?.counts.takeover_claims, 1);
  assert.equal(rows[0]?.counts.reply_messages, 1);
  assert.equal(rows[0]?.counts.avg_first_response_seconds, 60);
  assert.equal(rows[0]?.counts.work_seconds, 0);
  assert.equal(rows[1]?.agent_user_id, "agent-b");
  assert.equal(rows[1]?.counts.served_customers, 1);
});
