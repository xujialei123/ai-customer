import assert from "node:assert/strict";
import test from "node:test";
import {
  countDuplicateAiReplies,
  duplicateReplyRate,
  shouldOpenModelUnavailable,
  shouldOpenOrderApiDown,
  shouldOpenQueueBacklog,
  MODEL_WINDOW_MS,
  ORDER_FAIL_STREAK,
  QUEUE_BACKLOG_AGE_MS,
  QUEUE_BACKLOG_COUNT,
} from "./monitor";

test("同一入站后面两条 AI 出站算重复回复", () => {
  const conversationId = "c1";
  assert.equal(
    countDuplicateAiReplies([
      { conversationId, direction: "in", senderType: "customer", seq: 1 },
      { conversationId, direction: "out", senderType: "ai", seq: 2 },
      { conversationId, direction: "out", senderType: "ai", seq: 3 },
    ]),
    1,
  );
  assert.equal(
    countDuplicateAiReplies([
      { conversationId, direction: "in", senderType: "customer", seq: 1 },
      { conversationId, direction: "out", senderType: "ai", seq: 2 },
      { conversationId, direction: "in", senderType: "customer", seq: 3 },
      { conversationId, direction: "out", senderType: "human", seq: 4 },
    ]),
    0,
  );
  assert.equal(duplicateReplyRate(1, 4), 0.25);
  assert.equal(duplicateReplyRate(0, 0), 0);
});

test("模型失败率超过 30% 或连续超时才开单，未配置不算", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");
  const within = new Date(now.getTime() - 60_000);
  assert.equal(
    shouldOpenModelUnavailable({
      now,
      runs: [
        { status: "handover", reason: "model_unconfigured", createdAt: within },
        { status: "handover", reason: "model_unconfigured", createdAt: within },
        { status: "handover", reason: "model_unconfigured", createdAt: within },
      ],
    }),
    false,
  );
  assert.equal(
    shouldOpenModelUnavailable({
      now,
      runs: [
        { status: "failed", reason: "model_error", createdAt: within },
        { status: "suggestion", reason: "model", createdAt: within },
        { status: "failed", reason: "model_error", createdAt: within },
      ],
    }),
    true,
  );
  assert.equal(
    shouldOpenModelUnavailable({
      now,
      runs: [
        { status: "failed", reason: "model_timeout", createdAt: new Date(now.getTime() - 3_000) },
        { status: "failed", reason: "model_timeout", createdAt: new Date(now.getTime() - 2_000) },
        { status: "failed", reason: "model_timeout", createdAt: new Date(now.getTime() - 1_000) },
      ],
    }),
    true,
  );
  assert.equal(
    shouldOpenModelUnavailable({
      now,
      runs: [{ status: "failed", reason: "model_error", createdAt: new Date(now.getTime() - MODEL_WINDOW_MS - 1) }],
    }),
    false,
  );
});

test("只有仍在自动发送的账号才按积压开单", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");
  assert.equal(
    shouldOpenQueueBacklog({
      automationStatus: "paused",
      pendingCount: 1,
      oldestPendingAt: new Date(now.getTime() - QUEUE_BACKLOG_AGE_MS - 1),
      now,
    }),
    false,
  );
  assert.equal(
    shouldOpenQueueBacklog({
      automationStatus: "active",
      pendingCount: QUEUE_BACKLOG_COUNT,
      oldestPendingAt: new Date(now.getTime() - QUEUE_BACKLOG_AGE_MS),
      now,
    }),
    true,
  );
  assert.equal(
    shouldOpenQueueBacklog({
      automationStatus: "active",
      pendingCount: QUEUE_BACKLOG_COUNT + 1,
      oldestPendingAt: null,
      now,
    }),
    true,
  );
});

test("订单接口连续失败达到阈值才开单", () => {
  assert.equal(shouldOpenOrderApiDown(ORDER_FAIL_STREAK - 1), false);
  assert.equal(shouldOpenOrderApiDown(ORDER_FAIL_STREAK), true);
});
