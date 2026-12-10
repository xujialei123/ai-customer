import assert from "node:assert/strict";
import test from "node:test";
import {
  customerIdentity,
  decideMeituanOpen,
  meituanIngressItems,
  nextMeituanOpen,
  pickBubbleMediaUrl,
  receivedAtFromMeituan,
  type VisibleBubble,
} from "./transcript";

const now = new Date("2026-11-27T08:50:00.000Z");

test("头像里的用户号作为稳定客户键", () => {
  const identity = customerIdentity("https://img.meituan.net/avatar/u34088abc.jpg", "AXw710416874");
  assert.equal(identity.level, "strong");
  assert.equal(identity.key, "mt-user:u34088abc");
});

test("没有用户号时只按昵称暂记", () => {
  const identity = customerIdentity("", "AXw710416874");
  assert.equal(identity.level, "nickname_only");
  assert.equal(identity.conversationKey, "nick:AXw710416874");
});

test("气泡按时间从旧到新，平台消息号相同只留一条", () => {
  const bubbles: VisibleBubble[] = [
    bubble("2", "right", "16:48:52", "亲爱的正常洗护周期为5-7天 已读"),
    bubble("1", "left", "16:48:36", "是否免费上门取送？"),
    bubble("1", "left", "16:48:36", "是否免费上门取送？"),
    bubble("sep_1_before_0", "left", "", ""),
  ];
  const items = meituanIngressItems({ bubbles, now });
  assert.deepEqual(items.map((item) => item.platformMessageId), ["1", "2"]);
  assert.equal(items[0].direction, "in");
  assert.equal(items[0].senderType, "customer");
  assert.equal(items[1].direction, "out");
  assert.equal(items[1].senderType, "human");
  assert.equal(items[1].contentText.includes("已读"), false);
  assert.equal(items[0].platformConversationKey, "mt-user:u34088abc");
});

test("左侧出现两个顾客时整段不入库，避免串会话", () => {
  const bubbles = [
    bubble("1", "left", "16:48:36", "在吗"),
    { ...bubble("2", "left", "16:49:00", "你好"), nickname: "另一个人" },
  ];
  assert.equal(meituanIngressItems({ bubbles, now }).length, 0);
});

test("左侧气泡无昵称时可用列表昵称兜底入库", () => {
  const bubbles = [
    { ...bubble("1", "left", "16:48:36", "在吗"), nickname: "" },
    bubble("2", "right", "16:48:40", "您好"),
  ];
  assert.equal(meituanIngressItems({ bubbles, now }).length, 0);
  const items = meituanIngressItems({ bubbles, now, fallbackNickname: "AXw710416874" });
  assert.equal(items.length, 2);
  assert.equal(items[0].nickname, "AXw710416874");
  assert.equal(items[0].direction, "in");
});

test("带月日的时间用上海时区，只有钟点算今天", () => {
  assert.equal(receivedAtFromMeituan("16:48:36", now).toISOString(), "2026-11-27T08:48:36.000Z");
  assert.equal(receivedAtFromMeituan("7月28日 13:28:32", now).toISOString(), "2026-07-28T05:28:32.000Z");
});

test("白名单外的待回复不点开，冷却没到也不点", () => {
  const rows = [
    { name: "上岸版小帆", unread: 1, pendingReply: true },
    { name: "AXw710416874", unread: 0, pendingReply: true },
  ];
  assert.equal(nextMeituanOpen({
    rows,
    openCustomer: "",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), "AXw710416874");
  assert.equal(nextMeituanOpen({
    rows,
    openCustomer: "AXw710416874",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), null);
  assert.equal(nextMeituanOpen({
    rows,
    openCustomer: "",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 69_000,
    cooldownMs: 60_000,
  }), null);
  // 别人撞名不影响点开唯一的白名单未读
  assert.equal(nextMeituanOpen({
    rows: [
      { name: "同名甲", unread: 1, pendingReply: true },
      { name: "同名甲", unread: 0, pendingReply: false },
      { name: "AXw710416874", unread: 1, pendingReply: true },
    ],
    openCustomer: "",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), "AXw710416874");
  // 同一白名单昵称：一条待回复 + 一条历史，仍应点开（经营宝常见拆行）
  assert.equal(nextMeituanOpen({
    rows: [
      { name: "AXw710416874", unread: 1, pendingReply: true },
      { name: "QdN473687011", unread: 0, pendingReply: false },
      { name: "AXw710416874", unread: 0, pendingReply: false },
    ],
    openCustomer: "QdN473687011",
    audience: "whitelist",
    names: ["AXw710416874", "QdN473687011"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  }), "AXw710416874");
  // 两条同名都待回复：仍点开，由 openMeituanSession 优先点待回复行
  const dupPending = decideMeituanOpen({
    rows: [
      { name: "AXw710416874", unread: 1, pendingReply: true },
      { name: "AXw710416874", unread: 1, pendingReply: true },
    ],
    openCustomer: "",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  });
  assert.equal(dupPending.open, "AXw710416874");
  const skipped = decideMeituanOpen({
    rows: [{ name: "路人甲", unread: 2, pendingReply: true }],
    openCustomer: "",
    audience: "whitelist",
    names: ["AXw710416874"],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 60_000,
  });
  assert.equal(skipped.open, null);
  assert.match(skipped.reason, /白名单/);
  // 当前仍有待回复且已入库：先不切，避免两人来回抢
  const hold = decideMeituanOpen({
    rows: [
      { name: "AXw710416874", unread: 1, pendingReply: true },
      { name: "QdN473687011", unread: 1, pendingReply: true },
    ],
    openCustomer: "AXw710416874",
    audience: "all",
    names: [],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 4_000,
    currentIngested: true,
  });
  assert.equal(hold.open, null);
  assert.match(hold.reason, /已入库.*再切/);
  // 当前待回复已消掉，才切下一位
  assert.equal(nextMeituanOpen({
    rows: [
      { name: "AXw710416874", unread: 0, pendingReply: false },
      { name: "QdN473687011", unread: 1, pendingReply: true },
    ],
    openCustomer: "AXw710416874",
    audience: "all",
    names: [],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 4_000,
    currentIngested: true,
  }), "QdN473687011");
  // 尚未入库时仍可点开（先采当前或切去能采的人）
  assert.equal(nextMeituanOpen({
    rows: [
      { name: "AXw710416874", unread: 1, pendingReply: true },
      { name: "QdN473687011", unread: 1, pendingReply: true },
    ],
    openCustomer: "",
    audience: "all",
    names: [],
    now: 70_000,
    lastOpenAt: 0,
    cooldownMs: 4_000,
    currentIngested: false,
  }), "AXw710416874");
});

test("气泡采图排除头像与 data URI，保留内容图 URL", () => {
  const avatar = "https://img.meituan.net/avatar/u34088abc.jpg";
  assert.equal(
    pickBubbleMediaUrl({
      imageSrcs: [avatar, "data:image/png;base64,aaa", "https://p0.meituan.net/msg/cloth123.jpg"],
      avatarUrl: avatar,
    }),
    "https://p0.meituan.net/msg/cloth123.jpg",
  );
  assert.equal(pickBubbleMediaUrl({ imageSrcs: [avatar], avatarUrl: avatar }), "");
});

test("无字有图入库为 image，并带 mediaUrl", () => {
  const bubbles: VisibleBubble[] = [
    {
      ...bubble("9", "left", "16:50:01", ""),
      mediaUrl: "https://p0.meituan.net/msg/stain.jpg",
    },
  ];
  const items = meituanIngressItems({ bubbles, now });
  assert.equal(items.length, 1);
  assert.equal(items[0].messageType, "image");
  assert.equal(items[0].mediaUrl, "https://p0.meituan.net/msg/stain.jpg");
  assert.equal(items[0].contentText, "【图片】");
});

function bubble(messageId: string, side: "left" | "right", timeText: string, text: string): VisibleBubble {
  return {
    messageId,
    side,
    nickname: "AXw710416874",
    timeText,
    text,
    avatarUrl: side === "left" ? "https://img.meituan.net/avatar/u34088abc.jpg" : "",
  };
}
