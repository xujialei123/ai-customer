import assert from "node:assert/strict";
import test from "node:test";
import { guardModelReply, planCustomerTurn, scrubPlatformNames } from "./suggest-turn";

const base = { serviceMode: "ai", modelConfigured: false, hasStructuredPrice: false, hasStructuredSla: false };

test("价格和时效没有结构化表时转人工", () => {
  assert.equal(planCustomerTurn({ ...base, customerText: "是否免费上门取送？" }).reason, "needs_price_table");
  assert.equal(planCustomerTurn({ ...base, customerText: "大概几天可以洗完送回？" }).reason, "needs_sla_table");
});

test("转人工和模型没配置都不产出可发送回复", () => {
  const handover = planCustomerTurn({ ...base, customerText: "转人工" });
  assert.equal(handover.status, "handover");
  assert.equal(handover.reason, "rule_handover");
  const missing = planCustomerTurn({ ...base, customerText: "门店位置在哪里" });
  assert.equal(missing.reason, "model_unconfigured");
  assert.match(missing.suggestionText ?? "", /没有向顾客发送/);
});

test("问候只给短建议，带金额的模型草稿会被拦住", () => {
  const hello = planCustomerTurn({ ...base, customerText: "你好" });
  assert.equal(hello.status, "suggestion");
  assert.equal(hello.suggestionText, "在的，请问有什么可以帮您？");
  assert.equal(guardModelReply("大概 5 天，收费 99 元", base).ok, false);
  assert.equal(planCustomerTurn({ ...base, serviceMode: "human", customerText: "你好" }).status, "skipped");
});

test("对客文案擦掉美团抖音等平台名", () => {
  const cleaned = scrubPlatformNames("顾客可通过美团或抖音下单，也可到店。");
  assert.equal(cleaned.includes("美团"), false);
  assert.equal(cleaned.includes("抖音"), false);
  assert.match(cleaned, /线上渠道/);
  const guarded = guardModelReply("请到美团下单", base);
  assert.equal(guarded.ok, true);
  if (guarded.ok) assert.equal(guarded.text.includes("美团"), false);
});
