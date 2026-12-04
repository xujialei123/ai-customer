import assert from "node:assert/strict";
import test from "node:test";
import { averageFirstResponseSeconds, rollupDaily } from "./daily";

const confirmed = {
  eventName: "message.inbound.accepted",
  platformCode: "meituan",
  platformAccountId: "a",
  platformCustomerKey: "u1",
  identityStatus: "confirmed",
};

test("同一客户多条入站只算一人，未确认身份不进正式人数", () => {
  const counts = rollupDaily([
    confirmed,
    { ...confirmed, eventName: "message.inbound.accepted" },
    { ...confirmed, platformCode: "douyin", platformCustomerKey: "nick", identityStatus: "provisional" },
    { ...confirmed, eventName: "conversation.created" },
    { ...confirmed, eventName: "takeover.created" },
  ]);
  assert.equal(counts.consult_customers, 1);
  assert.equal(counts.unconfirmed_consults, 1);
  assert.equal(counts.inbound_messages, 3);
  assert.equal(counts.conversations_created, 1);
  assert.equal(counts.takeover_customers, 1);
  assert.equal(counts.handover_rate, 1);
});

test("没有正式咨询时转人工率是空的", () => {
  const counts = rollupDaily([{ ...confirmed, identityStatus: "provisional" }]);
  assert.equal(counts.consult_customers, 0);
  assert.equal(counts.handover_rate, null);
  assert.equal(counts.avg_first_response_seconds, null);
});

test("平均首次响应按会话第一轮入站到第一条出站", () => {
  const base = { ...confirmed, conversationId: "c1" };
  assert.equal(
    averageFirstResponseSeconds([
      { ...base, eventName: "message.inbound.accepted", occurredAt: new Date("2026-11-28T01:00:00.000Z") },
      { ...base, eventName: "message.outbound.sent", occurredAt: new Date("2026-11-28T01:00:45.000Z") },
      { ...base, conversationId: "c2", eventName: "message.inbound.accepted", occurredAt: new Date("2026-11-28T02:00:00.000Z") },
      { ...base, conversationId: "c2", eventName: "message.outbound.sent", occurredAt: new Date("2026-11-28T02:01:15.000Z") },
      { ...base, conversationId: "c3", eventName: "message.inbound.accepted", occurredAt: new Date("2026-11-28T03:00:00.000Z") },
    ]),
    60,
  );
});
