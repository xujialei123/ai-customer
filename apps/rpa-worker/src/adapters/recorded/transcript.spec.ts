import assert from "node:assert/strict";
import { nextRecordedOpen, recordedIngressItems, recordedMessageId } from "./transcript";

assert.equal(
  recordedMessageId({ platform: "demo", customer: "甲", side: "left", text: "你好", occurrence: 1 }),
  recordedMessageId({ platform: "demo", customer: "甲", side: "left", text: "你好", occurrence: 1 }),
);
assert.notEqual(
  recordedMessageId({ platform: "demo", customer: "甲", side: "left", text: "你好", occurrence: 1 }),
  recordedMessageId({ platform: "demo", customer: "甲", side: "left", text: "你好", occurrence: 2 }),
);

const items = recordedIngressItems({
  platformCode: "kuaishou_im",
  customer: "测试客",
  bubbles: [
    { side: "left", text: "多少钱" },
    { side: "right", text: "请稍等" },
  ],
  now: new Date("2026-12-04T05:00:00.000Z"),
});
assert.equal(items.length, 2);
assert.equal(items[0].identityLevel, "nickname_only");
assert.equal(items[0].direction, "in");
assert.equal(items[1].direction, "out");
assert.match(items[0].platformMessageId, /^rec:/);

assert.equal(
  nextRecordedOpen({
    rows: [{ name: "甲" }, { name: "乙" }],
    openCustomer: "甲",
    audience: "whitelist",
    names: ["乙"],
    now: 10_000,
    lastOpenAt: 0,
    cooldownMs: 1000,
  }),
  "乙",
);

assert.equal(
  nextRecordedOpen({
    rows: [{ name: "甲" }, { name: "甲" }],
    openCustomer: "",
    audience: "all",
    names: [],
    now: 10_000,
    lastOpenAt: 0,
    cooldownMs: 1000,
  }),
  null,
);

console.log("recorded transcript ok");
