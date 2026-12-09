import assert from "node:assert/strict";
import test from "node:test";
import {
  buildContextSummaryUserPrompt,
  buildSuggestChatMessages,
  CHAT_CONTEXT_MAX_CHARS,
  CHAT_CONTEXT_MAX_MESSAGES,
  CONTEXT_SUMMARY_EVERY_N,
  contextSummarySystemPrompt,
  isParrotingRecentHuman,
  shouldRefreshContextSummary,
} from "./chat-context";

test("收成单条 user 对话记录，人工标成人工客服而不是 assistant", () => {
  const messages = buildSuggestChatMessages({
    rows: [
      { seq: 2, direction: "out", senderType: "human", contentText: "z" },
      { seq: 1, direction: "in", senderType: "customer", contentText: "你好" },
      { seq: 3, direction: "in", senderType: "customer", contentText: "怎么预约" },
    ],
  });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
  assert.match(messages[0].content, /顾客：/);
  assert.match(messages[0].content, /人工客服：z/);
  assert.match(messages[0].content, /怎么预约/);
  assert.match(messages[0].content, /不要复述/);
  assert.doesNotMatch(messages[0].content, /^assistant/m);
});

test("超过条数时丢掉最老的，保留最近窗口", () => {
  const rows = Array.from({ length: CHAT_CONTEXT_MAX_MESSAGES + 5 }, (_, index) => ({
    seq: index + 1,
    direction: "in" as const,
    senderType: "customer",
    contentText: `第${index + 1}句`,
  }));
  const messages = buildSuggestChatMessages({ rows });
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, new RegExp(`第${6}句`));
  assert.match(messages[0].content, new RegExp(`第${CHAT_CONTEXT_MAX_MESSAGES + 5}句`));
});

test("超过汉字上限时继续砍最老的", () => {
  // 上限已提到约 1.6 万字，用更大块才能触发按字数裁剪。
  const rows = [
    { seq: 1, direction: "in", senderType: "customer", contentText: "甲".repeat(9_000) },
    { seq: 2, direction: "out", senderType: "human", contentText: "乙".repeat(9_000) },
    { seq: 3, direction: "in", senderType: "customer", contentText: "丙".repeat(100) },
  ];
  const messages = buildSuggestChatMessages({ rows, maxMessages: 20, maxChars: CHAT_CONTEXT_MAX_CHARS });
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /丙/);
  assert.doesNotMatch(messages[0].content, /甲{20}/);
  assert.ok(CHAT_CONTEXT_MAX_CHARS >= 16_000);
  assert.ok(CHAT_CONTEXT_MAX_MESSAGES >= 60);
});

test("空正文和平台回声不进入上下文", () => {
  const messages = buildSuggestChatMessages({
    rows: [
      { seq: 1, direction: "in", senderType: "customer", contentText: "   " },
      { seq: 2, direction: "out", senderType: "platform_system", contentText: "系统提示" },
      { seq: 3, direction: "in", senderType: "customer", contentText: "还在吗" },
    ],
  });
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /还在吗/);
});

test("短回复若精确等于最近人工出站，判定为鹦鹉学舌", () => {
  const rows = [
    { seq: 1, direction: "in", senderType: "customer", contentText: "干嘛呢" },
    { seq: 2, direction: "out", senderType: "human", contentText: "z" },
    { seq: 3, direction: "in", senderType: "customer", contentText: "你是说" },
  ];
  assert.equal(isParrotingRecentHuman({ reply: "z", rows }), true);
  assert.equal(isParrotingRecentHuman({ reply: "在的，请问有什么可以帮您？", rows }), false);
});

test("滚动摘要阈值：满 everyN 条或强制关闭才刷新", () => {
  assert.equal(shouldRefreshContextSummary({ lastSeq: 29, thruSeq: 0 }), false);
  assert.equal(shouldRefreshContextSummary({ lastSeq: 30, thruSeq: 0 }), true);
  assert.equal(shouldRefreshContextSummary({ lastSeq: 45, thruSeq: 30 }), false);
  assert.equal(shouldRefreshContextSummary({ lastSeq: 60, thruSeq: 30 }), true);
  assert.equal(shouldRefreshContextSummary({ lastSeq: 5, thruSeq: 0, force: true }), true);
  assert.equal(shouldRefreshContextSummary({ lastSeq: 0, force: true }), false);
  assert.ok(CONTEXT_SUMMARY_EVERY_N >= 30);
});

test("注入更早摘要时最近顾客句仍在，且不以摘要顶替原文", () => {
  const messages = buildSuggestChatMessages({
    rows: [
      { seq: 1, direction: "in", senderType: "customer", contentText: "最早一句" },
      { seq: 2, direction: "in", senderType: "customer", contentText: "现在问时效" },
    ],
    earlierSummary: "顾客此前咨询过取送范围",
  });
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /更早会话摘要/);
  assert.match(messages[0].content, /取送范围/);
  assert.match(messages[0].content, /本会话最近原文/);
  assert.match(messages[0].content, /现在问时效/);
  assert.match(messages[0].content, /订单以本轮查单为准/);
});

test("摘要系统提示禁止订单结论与平台名", () => {
  const prompt = contextSummarySystemPrompt();
  assert.match(prompt, /禁止/);
  assert.match(prompt, /订单状态|退款|赔偿/);
  assert.match(prompt, /美团|抖音/);
  const user = buildContextSummaryUserPrompt({
    previousSummary: "旧摘要",
    newLines: ["顾客：衣服破了", "AI：已转同事"],
  });
  assert.match(user, /已有摘要/);
  assert.match(user, /衣服破了/);
});
