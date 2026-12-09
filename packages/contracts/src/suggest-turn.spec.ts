import assert from "node:assert/strict";
import test from "node:test";
import {
  AFTERCARE_CARE_REPLY,
  CUSTOMER_CONFIRM,
  IMAGE_CARE_REPLY,
  classifyCustomerIntent,
  guardModelReply,
  planCustomerTurn,
  scrubPlatformNames,
} from "./suggest-turn";

const base = {
  serviceMode: "ai",
  modelConfigured: false,
  hasStructuredPrice: false,
  hasStructuredSla: false,
  hasKnowledgeEvidence: false,
};

test("意图：闲聊/问候 vs 咨询 vs 要人工", () => {
  assert.equal(
    planCustomerTurn({
      serviceMode: "pending_human",
      customerText: "在吗",
      modelConfigured: false,
    }).reason,
    "greeting",
  );
  assert.equal(
    planCustomerTurn({
      serviceMode: "pending_human",
      customerText: "能不能上门取？",
      modelConfigured: false,
    }).reason,
    "knowledge_miss",
  );
  assert.equal(classifyCustomerIntent("你好"), "chitchat");
  assert.equal(classifyCustomerIntent("哈喽"), "chitchat");
  assert.equal(classifyCustomerIntent("干嘛呢"), "chitchat");
  assert.equal(classifyCustomerIntent("无语了"), "chitchat");
  assert.equal(classifyCustomerIntent("？"), "chitchat");
  assert.equal(classifyCustomerIntent("好的好的你下去吧"), "chitchat");
  assert.equal(classifyCustomerIntent("没事了"), "chitchat");
  assert.equal(classifyCustomerIntent("不用了谢谢"), "chitchat");
  assert.equal(classifyCustomerIntent("是否免费上门取送？"), "consultation");
  assert.equal(classifyCustomerIntent("大概几天可以洗完送回？"), "consultation");
  assert.equal(classifyCustomerIntent("怎么预约上门取件？"), "consultation");
  assert.equal(classifyCustomerIntent("服务范围是多少"), "consultation");
  assert.equal(classifyCustomerIntent("网点在哪里"), "consultation");
  assert.equal(classifyCustomerIntent("转人工"), "handover");
});

test("闲聊不因缺知识转人工；咨询无知识才转人工", () => {
  const chat = planCustomerTurn({ ...base, customerText: "干嘛呢" });
  assert.equal(chat.status, "suggestion");
  assert.equal(chat.reason, "chitchat");
  assert.equal(planCustomerTurn({ ...base, customerText: "是否免费上门取送？" }).reason, "knowledge_miss");
  assert.equal(planCustomerTurn({ ...base, customerText: "大概几天可以洗完送回？" }).reason, "knowledge_miss");
  const withKb = planCustomerTurn({
    ...base,
    modelConfigured: true,
    hasKnowledgeEvidence: true,
    modelReply: "一般洗护约 3-5 天送回，具体以门店确认为准。",
    customerText: "大概几天可以洗完送回？",
  });
  assert.equal(withKb.status, "suggestion");
  assert.equal(withKb.reason, "model");
});

test("日常问候不转人工；明确要人工才转", () => {
  const hello = planCustomerTurn({ ...base, customerText: "你好" });
  assert.equal(hello.status, "suggestion");
  assert.equal(hello.reason, "greeting");
  const human = planCustomerTurn({ ...base, customerText: "转人工" });
  assert.equal(human.status, "handover");
  assert.equal(human.reason, "rule_handover");
  assert.equal(human.suggestionText, CUSTOMER_CONFIRM);
});

test("咨询无模型时转人工；闲聊无模型仍短回", () => {
  const missing = planCustomerTurn({
    ...base,
    hasKnowledgeEvidence: true,
    customerText: "门店位置在哪里",
  });
  assert.equal(missing.reason, "model_unconfigured");
  assert.equal(missing.suggestionText, CUSTOMER_CONFIRM);
  const chat = planCustomerTurn({ ...base, customerText: "人呢" });
  assert.equal(chat.status, "suggestion");
  assert.match(chat.suggestionText ?? "", /在的/);
});

test("知识命中时允许天数；退款仍拦", () => {
  assert.equal(guardModelReply("大概 5 天，收费 99 元", base).ok, false);
  assert.equal(guardModelReply("大概 5 天送回", { ...base, hasKnowledgeEvidence: true }).ok, true);
  assert.equal(guardModelReply("可以给您退款", { ...base, hasKnowledgeEvidence: true }).ok, false);
  assert.equal(planCustomerTurn({ ...base, serviceMode: "human", customerText: "你好" }).status, "skipped");
});

test("模型自认知识不足时转人工，并对客保留确认话术", () => {
  const plan = planCustomerTurn({
    ...base,
    modelConfigured: true,
    hasKnowledgeEvidence: true,
    modelReply: "我需要向人工同事确认后回复您。",
    customerText: "怎么预约",
  });
  assert.equal(plan.status, "handover");
  assert.equal(plan.reason, "knowledge_insufficient");
  assert.match(plan.suggestionText, /人工同事确认/);
  const miss = planCustomerTurn({ ...base, customerText: "服务范围是多少" });
  assert.equal(miss.status, "handover");
  assert.equal(miss.reason, "knowledge_miss");
  assert.match(miss.suggestionText, /人工同事确认/);
});

test("闲聊/结束语遇模型误说转人工时，仍短回不建接管", () => {
  const chat = planCustomerTurn({
    ...base,
    modelConfigured: true,
    modelReply: "您好，关于具体的服务范围或网点信息，我需要向人工同事确认后回复您。",
    customerText: "干嘛呢",
  });
  assert.equal(chat.status, "suggestion");
  assert.equal(chat.reason, "chitchat");
  const closing = planCustomerTurn({
    ...base,
    modelConfigured: true,
    modelReply: "您好，这个问题我需要向人工同事确认后回复您。",
    customerText: "好的好的你下去吧",
  });
  assert.equal(closing.status, "suggestion");
  assert.equal(closing.reason, "chitchat");
  assert.match(closing.suggestionText ?? "", /有需要再找我/);
});

test("规划器判定闲聊时，即使正则偏咨询也不因缺知识转人工", () => {
  const plan = planCustomerTurn({
    ...base,
    customerText: "那你们一般怎么安排的呢嗯嗯",
    intentOverride: "chitchat",
    modelConfigured: true,
    modelReply: "好的，您先忙，有事再叫我。",
  });
  assert.equal(plan.status, "suggestion");
  assert.equal(plan.reason, "chitchat");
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

test("图片描述像破损/水洗标时安抚并转人工，不定损", () => {
  const plan = planCustomerTurn({
    ...base,
    customerText: "[顾客图片描述] 衣袖有明显破损和污渍，可见水洗标",
    hasImageDescription: true,
  });
  assert.equal(plan.status, "handover");
  assert.equal(plan.reason, "image_aftercare");
  assert.equal(plan.suggestionText, IMAGE_CARE_REPLY);
  assert.match(plan.suggestionText ?? "", /补拍|水洗标|抱歉/);
  assert.doesNotMatch(plan.suggestionText ?? "", /赔偿|退款|定损/);
});

test("纯文字衣损也先安抚再转人工", () => {
  const plan = planCustomerTurn({
    ...base,
    customerText: "我的衣服被洗碎了怎么办",
  });
  assert.equal(plan.status, "handover");
  assert.equal(plan.reason, "image_aftercare");
  assert.equal(plan.suggestionText, AFTERCARE_CARE_REPLY);
  assert.match(plan.suggestionText ?? "", /抱歉|同事/);
});

test("带图售后可用模型安抚话术，但仍 handover；含赔偿金额的草稿丢弃", () => {
  const soft = planCustomerTurn({
    ...base,
    customerText: "[顾客图片描述] 外套拉链处磨损",
    hasImageDescription: true,
    modelConfigured: true,
    modelReply: "抱歉给您带来不便，已转同事核对；方便的话再拍一张拉链特写。",
  });
  assert.equal(soft.status, "handover");
  assert.equal(soft.reason, "image_aftercare");
  assert.match(soft.suggestionText ?? "", /拉链特写/);
  const money = planCustomerTurn({
    ...base,
    customerText: "[顾客图片描述] 污渍比较明显，我要赔偿",
    hasImageDescription: true,
    modelConfigured: true,
    modelReply: "建议赔偿 50 元。",
  });
  assert.equal(money.status, "handover");
  assert.equal(money.suggestionText, IMAGE_CARE_REPLY);
});
