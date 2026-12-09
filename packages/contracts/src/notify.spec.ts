import assert from "node:assert/strict";
import test from "node:test";
import { webhookTail, wecomAccepted, wecomNoticeBody, shouldOpenWorkerIncident } from "./notify";

test("正文只留昵称首字，手机号不会进群消息", () => {
  const body = wecomNoticeBody({
    platform: "美团",
    reason: "转人工",
    nickname: "徐😏😏",
    summary: "手机 13800138000 要退款",
  });
  assert.match(body, /客户：徐\*/);
  assert.equal(body.includes("😏"), false);
  assert.equal(body.includes("13800138000"), false);
  assert.match(body, /摘要：手机 {2}要退款/);
});

test("没配地址时末四位为空，配了也只留末四位", () => {
  assert.equal(webhookTail(undefined), null);
  assert.equal(webhookTail("   "), null);
  assert.equal(webhookTail("https://example.invalid/hook-abcd"), "abcd");
});

test("只有 errcode 为数字 0 才算企微已接收", () => {
  assert.equal(wecomAccepted({ errcode: 0 }), true);
  assert.equal(wecomAccepted({ errcode: "0" }), false);
  assert.equal(wecomAccepted({ errcode: 500 }), false);
  assert.equal(wecomAccepted(null), false);
});

test("工作台链接只带会话编号，不带登录令牌", () => {
  const body = wecomNoticeBody({
    platform: "美团",
    reason: "转人工",
    nickname: "测试",
    summary: "手机 13800138000",
    conversationId: "00000000-0000-4000-8000-0000000000c1",
    workspaceBase: "http://localhost:5173/",
  });
  assert.match(
    body,
    /\[打开工作台接管回复\]\(http:\/\/localhost:5173\/workspace\?conversation=00000000-0000-4000-8000-0000000000c1\)/,
  );
  assert.equal(body.includes("token"), false);
  assert.equal(body.includes("13800138000"), false);
});

test("有顾客图片时 markdown 附可点链接", () => {
  const body = wecomNoticeBody({
    platform: "抖音",
    reason: "售后",
    nickname: "客",
    summary: "衣服破了",
    imageUrl: "https://cdn.example.com/cloth.jpg",
  });
  assert.match(body, /\[查看顾客图片\]\(https:\/\/cdn\.example\.com\/cloth\.jpg\)/);
});

test("停用和没有心跳的边端不开离线异常", () => {
  const now = new Date("2026-11-28T04:00:00.000Z");
  const stale = new Date(now.getTime() - 3 * 60 * 1000);
  const fresh = new Date(now.getTime() - 60 * 1000);
  assert.equal(shouldOpenWorkerIncident({ status: "online", lastHeartbeatAt: stale, now }), true);
  assert.equal(shouldOpenWorkerIncident({ status: "offline", lastHeartbeatAt: fresh, now }), false);
  assert.equal(shouldOpenWorkerIncident({ status: "disabled", lastHeartbeatAt: stale, now }), false);
  assert.equal(shouldOpenWorkerIncident({ status: "online", lastHeartbeatAt: null, now }), false);
});
