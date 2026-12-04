import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../config/env";
import { acceptIngressBatch } from "../message/ingress";
import { enqueueWecomNotice, retryWecomFailures } from "./enqueue";
import { notifyUnclaimedTakeovers } from "./unclaimed";

loadDotEnv();

test("没配企微就记未发送，300 秒内同一会话不重复，失败会留下投递记录", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `wecom-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过通知集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  if (!brand) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const conversationId = "5752863a-efff-4ed1-9255-9c47168e5e63";
  const before = await prisma.conversation.findUnique({ where: { id: conversationId } });
  const keys = [`${stamp}-a`, `${stamp}-b`, `${stamp}-c`];
  try {
    const first = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId,
      dedupKey: keys[0],
      platform: "抖音",
      reason: "转人工",
      nickname: "徐😏😏",
      summary: "手机 13800138000 要转人工",
    });
    assert.equal(first.status, "unsent");
    assert.equal(first.markdown.includes("13800138000"), false);
    assert.match(first.markdown, /客户：徐\*/);

    const second = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId,
      dedupKey: keys[1],
      platform: "抖音",
      reason: "转人工",
      nickname: "徐😏😏",
      summary: "又一条",
    });
    assert.equal(second.status, "cooldown");

    const failed = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId: "00000000-0000-4000-8000-000000000099",
      dedupKey: keys[2],
      platform: "美团",
      reason: "账号失效",
      nickname: "AXw710416874",
      summary: "登录页",
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 500 }),
    });
    assert.equal(failed.status, "failed");
    const delivery = await prisma.notificationDelivery.findFirst({
      where: { notification: { dedupKey: keys[2] } },
    });
    assert.equal(delivery?.status, "failed");
    assert.equal(delivery?.responseCode, "500");

    const again = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId: "00000000-0000-4000-8000-000000000099",
      dedupKey: keys[2],
      platform: "美团",
      reason: "账号失效",
      nickname: "AXw710416874",
      summary: "登录页",
      webhookUrl: "https://example.invalid/hook",
      now: new Date(Date.now() + 301_000),
      send: async () => {
        throw new Error("同一去重键不应再次请求");
      },
    });
    assert.equal(again.status, "duplicate");

    const after = await prisma.conversation.findUnique({ where: { id: conversationId } });
    assert.equal(after?.serviceMode, before?.serviceMode);
    assert.equal(after?.version, before?.version);
    const rows = await prisma.notification.count({ where: { dedupKey: { in: keys } } });
    assert.equal(rows, 2);
  } finally {
    const notes = await prisma.notification.findMany({ where: { dedupKey: { in: keys } } });
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: notes.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { dedupKey: { in: keys } } });
    await prisma.$disconnect();
  }
});

test("新建接管会记一条未发送，同一会话再来一条不重复", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `take-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过通知集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  const savedWebhook = process.env.WECOM_WEBHOOK_URL;
  delete process.env.WECOM_WEBHOOK_URL;
  try {
    const first = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "1",
        platformConversationKey: stamp,
        platformCustomerKey: `${stamp}-customer`,
        identityLevel: "strong",
        nickname: "AXw710416874",
        direction: "in",
        senderType: "customer",
        messageType: "image",
        contentText: null,
        receivedAt: new Date(),
      }],
    });
    assert.equal(first[0]?.outcome, "accepted");
    const notes = await prisma.notification.findMany({
      where: { payload: { path: ["conversation_id"], equals: first[0]?.conversationId } },
    });
    assert.equal(notes.length, 1);
    assert.equal(notes[0]?.status, "unsent");
    const markdown = (notes[0]?.payload as { markdown?: string }).markdown ?? "";
    assert.match(markdown, /客户：A\*/);
    assert.match(markdown, /美团/);
    assert.match(markdown, new RegExp(`\\[打开工作台接管回复\\]\\(.*/workspace\\?conversation=${first[0]?.conversationId}\\)`));
    assert.equal(markdown.includes("token"), false);
    await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "2",
        platformConversationKey: stamp,
        platformCustomerKey: `${stamp}-customer`,
        identityLevel: "strong",
        nickname: "AXw710416874",
        direction: "in",
        senderType: "customer",
        messageType: "image",
        contentText: null,
        receivedAt: new Date(),
      }],
    });
    const again = await prisma.notification.count({
      where: { payload: { path: ["conversation_id"], equals: first[0]?.conversationId } },
    });
    assert.equal(again, 1);
  } finally {
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    const notes = await prisma.notification.findMany({ where: { brandId: brand.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } } });
    const related = notes.filter((item) => ids.includes(String((item.payload as { conversation_id?: string }).conversation_id)));
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
    await prisma.$disconnect();
  }
});

test("失败满 1 分钟会再投一次，没到时间不动", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `retry-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过通知集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  if (!brand) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  try {
    const failed = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId: "00000000-0000-4000-8000-000000000077",
      dedupKey: stamp,
      platform: "美团",
      reason: "账号失效",
      nickname: "AXw710416874",
      summary: "登录页",
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 500 }),
    });
    assert.equal(failed.status, "failed");
    const tooSoon = await retryWecomFailures(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send: async () => {
        throw new Error("未到 1 分钟不应重试");
      },
    });
    assert.equal(tooSoon, 0);
    const retried = await retryWecomFailures(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      now: new Date(Date.now() + 61_000),
      send: async () => ({ errcode: 0 }),
    });
    assert.equal(retried, 1);
    const note = await prisma.notification.findFirst({ where: { dedupKey: stamp }, include: { deliveries: true } });
    assert.equal(note?.status, "sent");
    assert.equal(note?.deliveries.length, 2);
  } finally {
    const notes = await prisma.notification.findMany({ where: { dedupKey: stamp } });
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: notes.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { dedupKey: stamp } });
    await prisma.$disconnect();
  }
});

test("失败满 5 次开一张异常单，不再投递", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `exhaust-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过通知集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  if (!brand) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  let noteId = "";
  try {
    const failed = await enqueueWecomNotice(prisma, {
      brandId: brand.id,
      conversationId: "00000000-0000-4000-8000-000000000088",
      dedupKey: stamp,
      platform: "美团",
      reason: "账号失效",
      nickname: "AXw710416874",
      summary: "登录页",
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 500 }),
    });
    assert.equal(failed.status, "failed");
    const start = Date.now();
    for (let step = 1; step <= 4; step += 1) {
      const retried = await retryWecomFailures(prisma, {
        brandId: brand.id,
        webhookUrl: "https://example.invalid/hook",
        now: new Date(start + step * 20 * 60_000),
        send: async () => ({ errcode: 500 }),
      });
      assert.equal(retried, 1);
    }
    const note = await prisma.notification.findFirst({ where: { dedupKey: stamp }, include: { deliveries: true } });
    noteId = note?.id ?? "";
    assert.equal(note?.status, "failed");
    assert.equal(note?.deliveries.length, 5);
    const incident = await prisma.incident.findFirst({ where: { dedupKey: `notification:${noteId}:wecom_exhausted` } });
    assert.equal(incident?.incidentType, "wecom_delivery_failed");
    assert.equal(incident?.severity, "high");
    const again = await retryWecomFailures(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      now: new Date(start + 5 * 20 * 60_000),
      send: async () => {
        throw new Error("满 5 次不应再投");
      },
    });
    assert.equal(again, 0);
    const count = await prisma.incident.count({ where: { dedupKey: `notification:${noteId}:wecom_exhausted` } });
    assert.equal(count, 1);
  } finally {
    const notes = await prisma.notification.findMany({ where: { dedupKey: stamp } });
    const ids = notes.map((item) => item.id);
    const incidents = await prisma.incident.findMany({ where: { resourceId: { in: ids.length > 0 ? ids : ["00000000-0000-4000-8000-000000000000"] } } });
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: incidents.map((item) => item.id) } } });
    await prisma.incident.deleteMany({ where: { id: { in: incidents.map((item) => item.id) } } });
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: ids } } });
    await prisma.notification.deleteMany({ where: { dedupKey: stamp } });
    await prisma.$disconnect();
  }
});

test("待认领满 3 分钟另发一条，不被新建通知的冷却吃掉", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `wait-${Date.now()}`;
  const savedWebhook = process.env.WECOM_WEBHOOK_URL;
  delete process.env.WECOM_WEBHOOK_URL;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
    await prisma.$disconnect();
    t.skip("没有数据库，跳过通知集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  const calls: string[] = [];
  try {
    const accepted = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "1",
        platformConversationKey: stamp,
        platformCustomerKey: `${stamp}-customer`,
        identityLevel: "strong",
        nickname: "AXw710416874",
        direction: "in",
        senderType: "customer",
        messageType: "image",
        contentText: null,
        receivedAt: new Date(),
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    await prisma.takeoverTask.updateMany({
      where: { conversationId, status: "waiting" },
      data: { createdAt: new Date(Date.now() - 4 * 60 * 1000) },
    });
    const noted = await notifyUnclaimedTakeovers(prisma, {
      brandId: brand.id,
      workspaceBase: "http://localhost:5173",
      webhookUrl: "https://example.invalid/hook",
      send: async (markdown) => {
        calls.push(markdown);
        return { errcode: 0 };
      },
    });
    assert.equal(noted, 1);
    assert.match(calls[0] ?? "", /超过 3 分钟/);
    assert.match(calls[0] ?? "", new RegExp(`\\[打开工作台接管回复\\]\\(.*/workspace\\?conversation=${conversationId}\\)`));
    assert.equal((calls[0] ?? "").includes("token"), false);
    const second = await notifyUnclaimedTakeovers(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send: async () => {
        throw new Error("180 秒内不应再发");
      },
    });
    assert.equal(second, 0);
  } finally {
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    const notes = await prisma.notification.findMany({ where: { brandId: brand.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } } });
    const related = notes.filter((item) => ids.includes(String((item.payload as { conversation_id?: string }).conversation_id)) || String((item.payload as { conversation_id?: string }).conversation_id) === account.id);
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.aiRun.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
    await prisma.$disconnect();
  }
});
