import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_WINDOW_MS,
  ackStatus,
  claimAction,
  classifyTarget,
  listDetectedPlatforms,
  listNeedsAttention,
  listNeedsAttentionScoped,
  listUnknownTabHosts,
  matchKnownFingerprint,
  planPatrol,
  workerLiveness,
} from "./rpa";

test("经营宝新旧地址都能认出，登录页不算可发送", () => {
  assert.equal(classifyTarget({ url: "https://g.dianping.com/srimworkbench/#/im", title: "经营宝商家IM工作台" }).page, "ready");
  assert.equal(classifyTarget({ url: "https://g.dianping.com/dzim-main-pc", title: "登录" }).page, "login_required");
  const douyin = classifyTarget({ url: "https://life.douyin.com/cs/web", title: "系统异常" });
  assert.equal(douyin.platform, "douyin");
  assert.equal(douyin.page, "page_broken");
  assert.equal(
    classifyTarget({ url: "https://life.douyin.com/cs/web?accountId=brand", title: "顾客咨询" }).page,
    "ready",
  );
  assert.equal(classifyTarget({ url: "https://ecom.meituan.com/bizaccount/login.html", title: "登录" }).platform, "meituan");
  assert.equal(classifyTarget({ url: "https://life.douyin.com/p/login", title: "登录" }).page, "login_required");
  assert.equal(planPatrol({ meituan: "login_required", douyin: "login_required", meituanBusy: false }).reason, "美团经营宝和抖音来客都需要登录");
});

test("美团还有未读时不把这一轮交给抖音；当前 tab 有未读则先清完再切", () => {
  const busy = planPatrol({ meituan: "ready", douyin: "ready", meituanBusy: true });
  assert.equal(busy.focus, "meituan");
  assert.equal(busy.reason, "美团还有未读，本轮切到美团");
  const idle = planPatrol({ meituan: "ready", douyin: "ready", meituanBusy: false, now: 1_000 });
  assert.equal(idle.focus, "douyin");
  const cooling = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: false,
    now: 1_000,
    douyinCooldownUntil: 2_000,
  });
  assert.equal(cooling.focus, "none");
  const coolingButBusy = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: false,
    douyinBusy: true,
    now: 1_000,
    douyinCooldownUntil: 2_000,
  });
  assert.equal(coolingButBusy.focus, "douyin");
  assert.equal(coolingButBusy.reason, "抖音还有未读，本轮切到抖音");
  const unread = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: false,
    meituanListReady: false,
  });
  assert.equal(unread.focus, "meituan");
  // 当前在抖音且抖音仍有未读：即使美团也有未读，本轮不切走。
  const stayDouyin = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: true,
    douyinBusy: true,
    currentTab: "douyin",
  });
  assert.equal(stayDouyin.focus, "douyin");
  assert.equal(stayDouyin.reason, "当前是抖音且还有未读，本轮不切走");
  // 当前在美团且美团仍有未读：不切到抖音。
  const stayMeituan = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: true,
    douyinBusy: true,
    currentTab: "meituan",
  });
  assert.equal(stayMeituan.focus, "meituan");
  assert.equal(stayMeituan.reason, "当前是美团且还有未读，本轮不切走");
  // 当前抖音已空闲、美团有未读：可以切回美团。
  const leaveDouyin = planPatrol({
    meituan: "ready",
    douyin: "ready",
    meituanBusy: true,
    douyinBusy: false,
    currentTab: "douyin",
  });
  assert.equal(leaveDouyin.focus, "meituan");
  assert.equal(listNeedsAttention([{ name: "甲", unread: 0, pendingReply: true }]), true);
  assert.equal(listNeedsAttention([{ name: "乙", unread: 0, pendingReply: false }]), false);
  assert.equal(
    listNeedsAttentionScoped(
      [
        { name: "路人", unread: 2, pendingReply: true },
        { name: "AXw710416874", unread: 0, pendingReply: false },
      ],
      { audience: "whitelist", names: ["AXw710416874"] },
    ),
    false,
  );
  assert.equal(
    listNeedsAttentionScoped(
      [{ name: "AXw710416874", unread: 1, pendingReply: true }],
      { audience: "whitelist", names: ["AXw710416874"] },
    ),
    true,
  );
  // 活跃+历史同昵称：待回复仍算美团有事
  assert.equal(
    listNeedsAttentionScoped(
      [
        { name: "AXw710416874", unread: 1, pendingReply: true },
        { name: "AXw710416874", unread: 0, pendingReply: false },
      ],
      { audience: "whitelist", names: ["AXw710416874"] },
    ),
    true,
  );
  // 两条同名都待回复也算有事，不再因撞名当成空闲
  assert.equal(
    listNeedsAttentionScoped(
      [
        { name: "AXw710416874", unread: 1, pendingReply: true },
        { name: "AXw710416874", unread: 1, pendingReply: true },
      ],
      { audience: "whitelist", names: ["AXw710416874"] },
    ),
    true,
  );
});

test("占坑 20 秒内不能再发送，看不到气泡不能记成成功", () => {
  const now = new Date("2026-11-27T06:00:00.000Z");
  assert.equal(claimAction({ deliveryStatus: "claiming", claimedAt: now }, new Date(now.getTime() + 1_000)), "skip");
  assert.equal(
    claimAction({ deliveryStatus: "claiming", claimedAt: new Date(now.getTime() - CLAIM_WINDOW_MS) }, now),
    "takeover",
  );
  assert.equal(ackStatus("sent", false), "rejected");
  assert.equal(ackStatus("sent", true), "sent");
  assert.equal(ackStatus("uncertain", false), "unknown");
});

test("心跳超过 30 秒显示离线，停用的冷备不会被心跳改成在线", () => {
  const now = new Date("2026-11-27T06:00:30.000Z");
  assert.equal(workerLiveness("online", new Date("2026-11-27T06:00:00.000Z"), now), "online");
  assert.equal(workerLiveness("online", new Date("2026-11-27T05:59:59.000Z"), now), "offline");
  assert.equal(workerLiveness("disabled", now, now), "disabled");
});

test("已知指纹可识别快手占位，未知主机单独列出且不冒充可巡检平台", () => {
  assert.equal(matchKnownFingerprint({ url: "https://im.kwaixiaodian.com/chat", title: "客服" }), "kuaishou");
  assert.equal(classifyTarget({ url: "https://im.kwaixiaodian.com/chat", title: "客服" }).platform, null);
  const detected = listDetectedPlatforms([
    { url: "https://g.dianping.com/srimworkbench/#/im", title: "经营宝" },
    { url: "https://im.kwaixiaodian.com/chat", title: "客服" },
    { url: "https://example.com/foo", title: "其他" },
  ]);
  assert.deepEqual(detected, ["meituan", "kuaishou"]);
  assert.deepEqual(listUnknownTabHosts([{ url: "https://example.com/foo", title: "其他" }]), ["example.com"]);
});
