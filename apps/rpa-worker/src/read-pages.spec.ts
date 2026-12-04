import assert from "node:assert/strict";
import test from "node:test";
import { isDouyinListNoise, isMeituanSystemAssign, sessionsFromDouyinCards } from "./read-pages";

test("抖音列表里的预警通知和纯数字不是顾客", () => {
  assert.equal(isDouyinListNoise("预警通知"), true);
  assert.equal(isDouyinListNoise("0123456789"), true);
  assert.equal(isDouyinListNoise("徐"), false);
});

test("日历浮层把卡片文字撑得很长时，仍然用名字节点认顾客", () => {
  const calendar = Array.from({ length: 40 }, (_, index) => String(index % 10)).join("\n");
  const rows = sessionsFromDouyinCards([
    { uname: "徐😏😏", raw: `${calendar}\n徐😏😏\n22天前`, badgeText: "01234567890123456789" },
    { uname: "", raw: calendar, badgeText: "" },
    { uname: "", raw: "乐意\n待回复", badgeText: "2" },
  ]).filter((row) => !isDouyinListNoise(row.name));
  assert.deepEqual(rows.map((row) => row.name), ["徐😏😏", "乐意"]);
  assert.equal(rows[0].pendingReply, false);
  assert.equal(rows[0].unread, 0);
  assert.equal(rows[1].pendingReply, true);
  assert.equal(rows[1].unread, 2);
});

test("相对时间「1分钟」不算待回复", () => {
  const rows = sessionsFromDouyinCards([
    { uname: "徐😏😏", raw: "徐😏😏\n很高兴为您服务\n1分钟", badgeText: "" },
  ]);
  assert.equal(rows[0].pendingReply, false);
  assert.equal(rows[0].unread, 0);
});

test("系统分配提示不算顾客待回复", () => {
  assert.equal(isMeituanSystemAssign("系统已将会话分配给yongxinxihu待回复"), true);
  assert.equal(isMeituanSystemAssign("请问羽绒服怎么洗"), false);
});
