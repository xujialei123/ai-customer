import assert from "node:assert/strict";
import test from "node:test";
import { extractOrderLookup } from "./order-query";
import {
  defaultPlannerSystemPrompt,
  lookupFromPlannerSlots,
  mergeOrderLookup,
  parsePlannerOutput,
} from "./planner";

test("规划提示要求 JSON 与查单槽位", () => {
  const prompt = defaultPlannerSystemPrompt();
  assert.match(prompt, /need_order/);
  assert.match(prompt, /order_slots/);
  assert.match(prompt, /只输出一个 JSON/);
  assert.match(prompt, /结束语/);
});

test("解析规划 JSON，含代码块包裹", () => {
  const plan = parsePlannerOutput(`\`\`\`json
{
  "intent": "order_status",
  "emotion": "impatient",
  "risk": "none",
  "need_knowledge": false,
  "need_order": true,
  "order_slots": { "order_no": "zd12345", "phone": null, "order_no_suffix": null },
  "reply_draft_if_no_tool": null
}
\`\`\``);
  assert.ok(plan);
  assert.equal(plan?.need_order, true);
  assert.equal(plan?.order_slots.order_no, "zd12345");
  assert.equal(plan?.risk, "none");
});

test("非法规划输出返回 null", () => {
  assert.equal(parsePlannerOutput("不是 JSON"), null);
  assert.equal(parsePlannerOutput('{"risk":"maybe","need_knowledge":true,"need_order":false}'), null);
  assert.equal(parsePlannerOutput('{"risk":"none","need_knowledge":"yes","need_order":false}'), null);
});

test("规划槽位可抽出 zd 单号；正则抽不出时 merge 用规划", () => {
  const text = "查一下zd12345啊";
  assert.equal(extractOrderLookup(text), null);
  const fromSlots = lookupFromPlannerSlots({ order_no: "zd12345" });
  assert.deepEqual(fromSlots, { key: "laundry_order_no", orderNo: "zd12345" });
  assert.deepEqual(mergeOrderLookup(null, { order_no: "zd12345" }), fromSlots);
});

test("正则命中时优先于规划槽位", () => {
  const regex = extractOrderLookup("查一下yl_20261118uFmK272");
  assert.ok(regex);
  const merged = mergeOrderLookup(regex, { order_no: "zd12345" });
  assert.deepEqual(merged, regex);
});

test("手机加后四位与仅手机槽位", () => {
  assert.deepEqual(lookupFromPlannerSlots({ phone: "13800138000", order_no_suffix: "1234" }), {
    key: "phone_and_suffix",
    phone: "13800138000",
    orderNoSuffix: "1234",
  });
  assert.deepEqual(lookupFromPlannerSlots({ phone: "13800138000" }), {
    key: "phone",
    phone: "13800138000",
  });
});
