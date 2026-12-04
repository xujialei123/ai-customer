import assert from "node:assert/strict";
import test from "node:test";
import { rollupByStore } from "./store";

const base = {
  eventName: "message.inbound.accepted",
  platformCode: "meituan",
  platformAccountId: "a",
  platformCustomerKey: "u1",
  identityStatus: "confirmed",
  conversationId: "c1",
  occurredAt: new Date("2026-11-28T01:00:00.000Z"),
};

test("只有可靠绑定进门店行，其余进未归属", () => {
  const result = rollupByStore([
    { ...base, storeId: "s1", storeBindSource: "manual" },
    { ...base, platformCustomerKey: "u2", conversationId: "c2", storeId: "s1", storeBindSource: "order" },
    { ...base, platformCustomerKey: "u3", conversationId: "c3", storeId: "s2", storeBindSource: "hint" },
    { ...base, platformCustomerKey: "u4", conversationId: "c4", storeId: null, storeBindSource: "none" },
    {
      ...base,
      eventName: "message.outbound.sent",
      storeId: "s1",
      storeBindSource: "manual",
      payload: { sender_type: "human" },
    },
  ]);
  assert.equal(result.attributed.length, 1);
  assert.equal(result.attributed[0]?.store_id, "s1");
  assert.equal(result.attributed[0]?.counts.consult_customers, 2);
  assert.equal(result.attributed[0]?.counts.human_served_customers, 1);
  assert.equal(result.unattributed.consult_customers, 2);
  assert.equal(result.coverage, 0.5);
});

test("没有咨询时覆盖率为空", () => {
  const result = rollupByStore([]);
  assert.equal(result.coverage, null);
  assert.equal(result.unattributed.consult_customers, 0);
});
