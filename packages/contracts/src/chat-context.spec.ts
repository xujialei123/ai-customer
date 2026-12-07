import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSuggestChatMessages,
  CHAT_CONTEXT_MAX_CHARS,
  CHAT_CONTEXT_MAX_MESSAGES,
  isParrotingRecentHuman,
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
  const rows = [
    { seq: 1, direction: "in", senderType: "customer", contentText: "甲".repeat(2_500) },
    { seq: 2, direction: "out", senderType: "human", contentText: "乙".repeat(2_500) },
    { seq: 3, direction: "in", senderType: "customer", contentText: "丙".repeat(100) },
  ];
  const messages = buildSuggestChatMessages({ rows, maxMessages: 20, maxChars: CHAT_CONTEXT_MAX_CHARS });
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /丙/);
  assert.doesNotMatch(messages[0].content, /甲{20}/);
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
