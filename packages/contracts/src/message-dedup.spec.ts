import assert from "node:assert/strict";
import test from "node:test";
import { isPageReplay, messageFingerprint, replyBlockReason, handoverEscalation, shouldReleaseAssignee, shouldCloseAiIdle, aiIdleResolution, unrepliedEscalation, AI_IDLE_CLOSE_MS, ASSIGNEE_RELEASE_MS, SUPERVISOR_WAIT_MS, SEVERE_WAIT_MS, serviceModeAfterReopen } from "./message-dedup";

const base = {
  platformCode: "meituan",
  conversationKey: "conv-1",
  direction: "in" as const,
  senderType: "customer",
  text: "在吗",
};

test("指纹带上方向和发送方，客户和客服说同一句话不会撞车", () => {
  const inbound = messageFingerprint(base);
  const outbound = messageFingerprint({ ...base, direction: "out", senderType: "ai" });
  assert.notEqual(inbound, outbound);
});

test("90 秒内最后一条相同则视为页面重放", () => {
  const fingerprint = messageFingerprint(base);
  const first = new Date("2026-11-27T02:00:00.000Z");
  const replay = isPageReplay(
    { fingerprint, direction: "in", receivedAt: first },
    { fingerprint, direction: "in", receivedAt: new Date(first.getTime() + 10_000) },
  );
  assert.equal(replay, true);
});

test("隔两分钟再说一次在吗是新消息", () => {
  const fingerprint = messageFingerprint(base);
  const first = new Date("2026-11-27T02:00:00.000Z");
  const again = isPageReplay(
    { fingerprint, direction: "in", receivedAt: first },
    { fingerprint, direction: "in", receivedAt: new Date(first.getTime() + 120_000) },
  );
  assert.equal(again, false);
});

test("中间已经有品牌回复时，不能把下一条客户消息当成重放", () => {
  const fingerprint = messageFingerprint(base);
  const again = isPageReplay(
    { fingerprint: "other", direction: "out", receivedAt: new Date("2026-11-27T02:00:10.000Z") },
    { fingerprint, direction: "in", receivedAt: new Date("2026-11-27T02:00:20.000Z") },
  );
  assert.equal(again, false);
});

test("待认领和还在 AI 的会话不能直接发送", () => {
  assert.equal(replyBlockReason({ lifecycle: "open", serviceMode: "pending_human", assigneeUserId: null, actorUserId: "a" }), "待认领");
  assert.equal(replyBlockReason({ lifecycle: "open", serviceMode: "ai", assigneeUserId: null, actorUserId: "a" }), "需先接管");
  assert.equal(replyBlockReason({ lifecycle: "open", serviceMode: "human", assigneeUserId: "b", actorUserId: "a" }), "需先接管");
  assert.equal(replyBlockReason({ lifecycle: "closed", serviceMode: "human", assigneeUserId: "a", actorUserId: "a" }), "会话已关闭");
  assert.equal(replyBlockReason({ lifecycle: "open", serviceMode: "human", assigneeUserId: "a", actorUserId: "a" }), null);
});

test("未解决的会话重开后不回到 AI", () => {
  assert.equal(serviceModeAfterReopen("human"), "pending_human");
  assert.equal(serviceModeAfterReopen("ai"), "ai");
});

test("超时只升级提示，调用方不能据此改处理人", () => {
  const now = new Date("2026-11-28T04:00:00.000Z");
  assert.equal(handoverEscalation({
    serviceMode: "pending_human",
    waitingSince: new Date("2026-11-28T03:50:00.000Z"),
    lastInboundAt: null,
    lastHumanOutboundAt: null,
    now,
  }), "waiting_severe");
  assert.equal(handoverEscalation({
    serviceMode: "human",
    waitingSince: null,
    lastInboundAt: new Date("2026-11-28T03:50:00.000Z"),
    lastHumanOutboundAt: null,
    now,
  }), "response_timeout");
  assert.equal(handoverEscalation({
    serviceMode: "human",
    waitingSince: null,
    lastInboundAt: new Date("2026-11-28T03:50:00.000Z"),
    lastHumanOutboundAt: new Date("2026-11-28T03:55:00.000Z"),
    now,
  }), "none");
});

test("满 4 小时仍无人工回复才放回待接管", () => {
  const inbound = new Date("2026-11-28T00:00:00.000Z");
  const due = new Date(inbound.getTime() + ASSIGNEE_RELEASE_MS);
  const base = { serviceMode: "human", lifecycle: "open", lastInboundAt: inbound, lastHumanOutboundAt: null };
  assert.equal(shouldReleaseAssignee({ ...base, now: new Date(due.getTime() - 1) }), false);
  assert.equal(shouldReleaseAssignee({ ...base, now: due }), true);
  assert.equal(shouldReleaseAssignee({ ...base, lastHumanOutboundAt: due, now: new Date(due.getTime() + 60_000) }), false);
  assert.equal(shouldReleaseAssignee({ ...base, serviceMode: "ai", now: due }), false);
});

test("满 2 小时通知主管，满 8 小时升为严重，已回复的不算", () => {
  const inbound = new Date("2026-11-28T00:00:00.000Z");
  const base = { serviceMode: "human", lifecycle: "open", lastInboundAt: inbound, lastHumanOutboundAt: null };
  assert.equal(unrepliedEscalation({ ...base, now: new Date(inbound.getTime() + SUPERVISOR_WAIT_MS - 1) }), "none");
  assert.equal(unrepliedEscalation({ ...base, now: new Date(inbound.getTime() + SUPERVISOR_WAIT_MS) }), "supervisor");
  assert.equal(unrepliedEscalation({ ...base, serviceMode: "pending_human", now: new Date(inbound.getTime() + SEVERE_WAIT_MS) }), "severe");
  assert.equal(unrepliedEscalation({ ...base, lastHumanOutboundAt: inbound, now: new Date(inbound.getTime() + SEVERE_WAIT_MS) }), "none");
  assert.equal(unrepliedEscalation({ ...base, serviceMode: "ai", now: new Date(inbound.getTime() + SEVERE_WAIT_MS) }), "none");
});

test("AI 空闲关闭只接受全程 AI 且最后一条出站已送达", () => {
  const inbound = new Date("2026-11-28T00:00:00.000Z");
  const ready = {
    serviceMode: "ai",
    lifecycle: "open",
    lastInboundAt: inbound,
    hasOpenHumanTask: false,
    hasPendingOutbound: false,
    modeHistory: ["ai"],
    lastOutbound: { senderType: "ai", deliveryStatus: "sent" },
  };
  assert.equal(shouldCloseAiIdle({ ...ready, now: new Date(inbound.getTime() + AI_IDLE_CLOSE_MS - 1) }), false);
  assert.equal(shouldCloseAiIdle({ ...ready, now: new Date(inbound.getTime() + AI_IDLE_CLOSE_MS) }), true);
  assert.equal(shouldCloseAiIdle({ ...ready, modeHistory: ["pending_human", "ai"], now: new Date(inbound.getTime() + AI_IDLE_CLOSE_MS) }), false);
  assert.equal(shouldCloseAiIdle({ ...ready, lastOutbound: { senderType: "human", deliveryStatus: "sent" }, now: new Date(inbound.getTime() + AI_IDLE_CLOSE_MS) }), false);
  assert.equal(shouldCloseAiIdle({ ...ready, hasPendingOutbound: true, now: new Date(inbound.getTime() + AI_IDLE_CLOSE_MS) }), false);
  assert.equal(aiIdleResolution(null), "resolved");
  assert.equal(aiIdleResolution("order_lookup_failed"), "unresolved");
  assert.equal(aiIdleResolution("retrieval_failed"), "unresolved");
});
