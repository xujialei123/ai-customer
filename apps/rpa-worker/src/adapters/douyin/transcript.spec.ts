import assert from "node:assert/strict";
import test from "node:test";
import { douyinIngressItems, douyinMessageId, nextDouyinOpen, receivedAtFromDouyin } from "./transcript";

const now = new Date("2026-11-28T02:00:00.000Z");

test("抖音没有用户号，按昵称暂记，撤回提示不入库", () => {
  const items = douyinIngressItems({
    customer: "徐😏😏",
    now,
    bubbles: [
      { side: "right", text: "该消息已被撤回", timeText: "11 月 5 日 下午 4:06" },
      { side: "left", text: "门店位置在哪里", timeText: "11 月 5 日 下午 4:06" },
      { side: "right", text: "你好", timeText: "11 月 5 日 下午 4:06" },
    ],
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].identityLevel, "nickname_only");
  assert.equal(items[0].platformCustomerKey, "nick:徐😏😏");
  assert.equal(items[0].direction, "in");
  assert.equal(items[1].direction, "out");
  assert.equal(items[1].senderType, "human");
  assert.notEqual(items[0].platformMessageId, items[1].platformMessageId);
});

test("预警通知和空顾客不入库", () => {
  assert.equal(douyinIngressItems({ customer: "预警通知", bubbles: [{ side: "left", text: "在吗", timeText: "" }], now }).length, 0);
  assert.equal(douyinIngressItems({ customer: "", bubbles: [{ side: "left", text: "在吗", timeText: "" }], now }).length, 0);
});

test("相同正文按出现次序分成两条，编号可以重复算出来", () => {
  const first = douyinMessageId({ customer: "徐", side: "left", timeText: "", text: "在吗", occurrence: 1 });
  const second = douyinMessageId({ customer: "徐", side: "left", timeText: "", text: "在吗", occurrence: 2 });
  assert.notEqual(first, second);
  assert.equal(first, douyinMessageId({ customer: "徐", side: "left", timeText: "", text: "在吗", occurrence: 1 }));
  const items = douyinIngressItems({
    customer: "徐",
    now,
    bubbles: [
      { side: "left", text: "在吗", timeText: "" },
      { side: "left", text: "在吗", timeText: "" },
    ],
  });
  assert.equal(items.length, 2);
  assert.notEqual(items[0].platformMessageId, items[1].platformMessageId);
});

test("下午时间按上海时间解析", () => {
  const at = receivedAtFromDouyin("11 月 5 日 下午 4:06", now);
  assert.equal(at.toISOString(), "2026-11-05T08:06:00.000Z");
});

test("同一屏同名不点开，名单外的未读也不点", () => {
  const rows = [
    { name: "徐😏😏", unread: 1, pendingReply: true },
    { name: "徐😏😏", unread: 0, pendingReply: false },
  ];
  assert.equal(nextDouyinOpen({
    rows,
    openCustomer: "",
    audience: "whitelist",
    names: ["徐😏😏"],
    now: 120_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), null);
  assert.equal(nextDouyinOpen({
    rows: [{ name: "乐意", unread: 2, pendingReply: true }],
    openCustomer: "徐😏😏",
    audience: "whitelist",
    names: ["徐😏😏"],
    now: 120_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), null);
  assert.equal(nextDouyinOpen({
    rows: [
      { name: "撞名", unread: 1, pendingReply: true },
      { name: "撞名", unread: 0, pendingReply: false },
      { name: "徐😏😏", unread: 1, pendingReply: true },
    ],
    openCustomer: "",
    audience: "whitelist",
    names: ["徐😏😏"],
    now: 120_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), "徐😏😏");
});
