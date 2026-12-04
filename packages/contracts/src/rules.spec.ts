import assert from "node:assert/strict";
import test from "node:test";
import { applyRules, defaultRuleDocument, rulePublishErrors } from "./rules";

test("赔偿命中转人工并打标签，多少钱不命中", () => {
  const { rules } = defaultRuleDocument();
  const hit = applyRules(rules, {
    text: "衣服破了要赔偿",
    messageType: "text",
    platform: "meituan",
    customerStatus: "active",
    accountStatus: "active",
  });
  assert.equal(hit.length, 1);
  assert.equal(hit[0]?.stopAutoReply, true);
  assert.equal(hit[0]?.actions.some((item) => item.action === "add_tag"), true);
  assert.equal(hit[0]?.actions.some((item) => item.action === "handover"), true);
  assert.equal(
    applyRules(rules, {
      text: "多少钱",
      messageType: "text",
      platform: "meituan",
      customerStatus: "active",
      accountStatus: "active",
    }).length,
    0,
  );
});

test("发布回归挡住错误的价格转人工规则", () => {
  const bad = {
    rules: [
      {
        id: "bad-price",
        priority: 1,
        enabled: true,
        when: { all: [{ field: "message.text" as const, op: "contains_any" as const, value: ["多少钱"] }] },
        then: [{ action: "handover" as const, reason: "price" }],
      },
    ],
  };
  const errors = rulePublishErrors(bad);
  assert.equal(errors.some((item) => item.includes("多少钱")), true);
  assert.equal(rulePublishErrors(defaultRuleDocument()).length, 0);
});
