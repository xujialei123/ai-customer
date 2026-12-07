import assert from "node:assert/strict";
import test from "node:test";
import { handoverPublishErrors, handoverWordsMatch, planCustomerTurn } from "./index";

test("草稿里的新词不会被当成已发布词表", () => {
  assert.equal(handoverWordsMatch("门店位置在哪里", ["投诉", "人工"]), false);
  assert.equal(handoverWordsMatch("门店位置在哪里", ["投诉", "人工", "门店"]), true);
  const plan = planCustomerTurn({
    serviceMode: "ai",
    customerText: "门店位置在哪里",
    modelConfigured: false,
    hasStructuredPrice: false,
    hasStructuredSla: false,
    handoverWords: ["投诉", "赔偿", "人工"],
  });
  // 咨询类无知识命中 → knowledge_miss（不再先卡模型是否配置）
  assert.equal(plan.reason, "knowledge_miss");
});

test("人呢、在吗这类催促不算转人工，转人工仍要命中", () => {
  assert.equal(handoverWordsMatch("人呢", ["投诉", "赔偿", "退款", "补偿", "改价", "人工"]), false);
  assert.equal(handoverWordsMatch("在吗", ["投诉", "赔偿", "退款", "补偿", "改价", "人工"]), false);
  assert.equal(handoverWordsMatch("转人工", ["投诉", "赔偿", "退款", "补偿", "改价", "人工"]), true);
  const plan = planCustomerTurn({
    serviceMode: "ai",
    customerText: "人呢",
    modelConfigured: true,
    modelReply: "在的，请问有什么可以帮您？",
    hasStructuredPrice: false,
    hasStructuredSla: false,
    handoverWords: ["投诉", "赔偿", "退款", "补偿", "改价", "人工"],
  });
  assert.equal(plan.status, "suggestion");
});

test("发布前赔偿必须命中，价格和时效不能写进词表", () => {
  assert.deepEqual(handoverPublishErrors(["赔偿", "人工", "门店"]), []);
  assert.match(handoverPublishErrors(["人工"]).join(" "), /赔偿/);
  assert.match(handoverPublishErrors(["赔偿", "人工", "多少钱"]).join(" "), /多少钱/);
  assert.match(handoverPublishErrors(["赔偿", "人工", "几天"]).join(" "), /几天能好/);
});
