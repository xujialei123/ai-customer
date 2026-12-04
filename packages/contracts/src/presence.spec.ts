import assert from "node:assert/strict";
import test from "node:test";
import { shadowAccuracy, workSecondsInWindow } from "./presence";

test("工时只累计 online 和 busy", () => {
  const start = new Date("2026-11-28T00:00:00.000Z");
  const end = new Date("2026-11-28T02:00:00.000Z");
  const seconds = workSecondsInWindow(
    [
      { presence: "online", changedAt: new Date("2026-11-28T00:10:00.000Z") },
      { presence: "busy", changedAt: new Date("2026-11-28T00:40:00.000Z") },
      { presence: "offline", changedAt: new Date("2026-11-28T01:10:00.000Z") },
    ],
    start,
    end,
  );
  assert.equal(seconds, 60 * 60);
});

test("没有对照记录时准确率是空的", () => {
  assert.equal(shadowAccuracy({ adoptedTrue: 0, adoptedFalse: 0, pending: 3 }).adopted_rate, null);
  assert.equal(shadowAccuracy({ adoptedTrue: 3, adoptedFalse: 1, pending: 0 }).adopted_rate, 0.75);
});
