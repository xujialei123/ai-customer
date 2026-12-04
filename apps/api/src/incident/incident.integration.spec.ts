import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../config/env";
import { messageFingerprint } from "@aic/contracts";
import { acceptIngressBatch } from "../message/ingress";
import { resetOrderApiFailures } from "../order/failures";
import {
  openOrderApiDownIncident,
  openSendUnknownIncident,
  recordPlatformFaults,
  resolveIncident,
  scanMonitorIncidents,
  scanUnrepliedIncidents,
  scanWorkerIncidents,
} from "./scan";

loadDotEnv();

test("边端离线只开一张单，心跳恢复后仍要人工关闭", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `off-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  if (!brand) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const worker = await prisma.rpaWorker.create({
    data: {
      brandId: brand.id,
      code: stamp,
      name: stamp,
      status: "online",
      lastHeartbeatAt: new Date(Date.now() - 5 * 60 * 1000),
    },
  });
  const calls: string[] = [];
  const send = async (markdown: string) => {
    calls.push(markdown);
    return { errcode: 0 };
  };
  try {
    const opened = await scanWorkerIncidents(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send,
    });
    assert.equal(opened, 1);
    assert.equal(calls.length, 1);
    assert.match(calls[0] ?? "", /边端异常/);
    assert.equal((calls[0] ?? "").includes("13800138000"), false);
    const again = await scanWorkerIncidents(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send,
    });
    assert.equal(again, 0);
    assert.equal(calls.length, 1);
    await prisma.rpaWorker.update({ where: { id: worker.id }, data: { lastHeartbeatAt: new Date() } });
    await scanWorkerIncidents(prisma, { brandId: brand.id, webhookUrl: "https://example.invalid/hook", send });
    const current = await prisma.incident.findFirst({
      where: { resourceId: worker.id, status: "open" },
      include: { events: true },
    });
    assert.ok(current);
    assert.equal(current?.events.some((item) => item.kind === "recovered"), true);
    await assert.rejects(
      () => resolveIncident(prisma, { brandId: brand.id, incidentId: current.id, note: "好" }),
      (error: unknown) => {
        const body = error && typeof error === "object" && "getResponse" in error
          ? (error as { getResponse: () => { message?: string } }).getResponse()
          : null;
        assert.match(body?.message ?? "", /关闭要写原因/);
        return true;
      },
    );
    await resolveIncident(prisma, { brandId: brand.id, incidentId: current!.id, note: "已经换回" });
    const closed = await prisma.incident.findUnique({ where: { id: current!.id } });
    assert.equal(closed?.status, "resolved");
  } finally {
    const notes = await prisma.notification.findMany({ where: { dedupKey: { startsWith: "incident:" } } });
    const related = notes.filter((item) => String((item.payload as { conversation_id?: string }).conversation_id) === worker.id);
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    const incidents = await prisma.incident.findMany({ where: { resourceId: worker.id } });
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: incidents.map((item) => item.id) } } });
    await prisma.incident.deleteMany({ where: { resourceId: worker.id } });
    await prisma.rpaWorker.delete({ where: { id: worker.id } });
    await prisma.$disconnect();
  }
});

test("发送结果不确定只开一张单，第二条只追加记录", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `unk-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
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
  const calls: string[] = [];
  try {
    const first = await openSendUnknownIncident(prisma, {
      brandId: brand.id,
      platformAccountId: account.id,
      accountName: account.name,
      webhookUrl: "https://example.invalid/hook",
      send: async (markdown) => {
        calls.push(markdown);
        return { errcode: 0 };
      },
    });
    assert.equal(first, "opened");
    const second = await openSendUnknownIncident(prisma, {
      brandId: brand.id,
      platformAccountId: account.id,
      accountName: account.name,
      webhookUrl: "https://example.invalid/hook",
      send: async () => {
        throw new Error("未关闭时不应再发");
      },
    });
    assert.equal(second, "appended");
    assert.equal(calls.length, 1);
    assert.match(calls[0] ?? "", /发送结果不确定/);
    const rows = await prisma.incident.count({ where: { resourceId: account.id, status: "open" } });
    assert.equal(rows, 1);
  } finally {
    const notes = await prisma.notification.findMany({ where: { dedupKey: { startsWith: "incident:" } } });
    const related = notes.filter((item) => String((item.payload as { conversation_id?: string }).conversation_id) === account.id);
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    const incidents = await prisma.incident.findMany({ where: { resourceId: account.id } });
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: incidents.map((item) => item.id) } } });
    await prisma.incident.deleteMany({ where: { resourceId: account.id } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  }
});

test("登录失效会停掉自动发送并只开一张单，页面恢复后单还在", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `login-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const started = new Date();
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "active" },
  });
  const calls: string[] = [];
  const send = async (markdown: string) => {
    calls.push(markdown);
    return { errcode: 0 };
  };
  try {
    const opened = await recordPlatformFaults(prisma, {
      brandId: brand.id,
      platforms: { meituan: "login_required", douyin: "ready" },
      webhookUrl: "https://example.invalid/hook",
      send,
    });
    assert.ok(opened >= 1);
    const row = await prisma.platformAccount.findUnique({ where: { id: account.id } });
    assert.equal(row?.automationStatus, "login_required");
    const kept = await prisma.platformAccount.findFirst({ where: { brandId: brand.id, name: "工作台验收" } });
    assert.equal(kept?.automationStatus, "paused");
    const again = await recordPlatformFaults(prisma, {
      brandId: brand.id,
      platforms: { meituan: "login_required", douyin: "ready" },
      webhookUrl: "https://example.invalid/hook",
      send,
    });
    assert.equal(again, 0);
    const firstCalls = calls.length;
    await recordPlatformFaults(prisma, {
      brandId: brand.id,
      platforms: { meituan: "ready", douyin: "ready" },
      webhookUrl: "https://example.invalid/hook",
      send,
    });
    const restored = await prisma.platformAccount.findUnique({ where: { id: account.id } });
    assert.equal(restored?.automationStatus, "active");
    const incident = await prisma.incident.findFirst({
      where: { resourceId: account.id, incidentType: "login_required" },
      include: { events: true },
    });
    assert.equal(incident?.status, "open");
    assert.equal(incident?.events.some((item) => item.kind === "recovered"), true);
    assert.equal(calls.length, firstCalls);
    assert.match(calls[0] ?? "", /需要登录/);
  } finally {
    const created = await prisma.incident.findMany({ where: { openedAt: { gte: started } } });
    const ids = created.map((item) => item.id);
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: ids } } });
    await prisma.incident.deleteMany({ where: { id: { in: ids } } });
    const notes = await prisma.notification.findMany({ where: { dedupKey: { startsWith: "incident:" } } });
    const related = notes.filter((item) => ids.some((id) => item.dedupKey.includes(id)));
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  }
});

test("风控暂停和页面结构失效各开一张，人工暂停保持不动", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `risk-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const meituan = await prisma.platform.findUnique({ where: { code: "meituan" } });
  const douyin = await prisma.platform.findUnique({ where: { code: "douyin" } });
  if (!brand || !meituan || !douyin) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const started = new Date();
  const held = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: meituan.id, name: `${stamp}-hold`, externalAccount: `${stamp}-hold`, automationStatus: "risk_hold" },
  });
  const broken = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: douyin.id, name: `${stamp}-page`, externalAccount: `${stamp}-page`, automationStatus: "active" },
  });
  try {
    const opened = await recordPlatformFaults(prisma, {
      brandId: brand.id,
      platforms: { meituan: "ready", douyin: "page_broken" },
      riskAccountIds: [held.id],
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 0 }),
    });
    assert.ok(opened >= 2);
    const hold = await prisma.platformAccount.findUnique({ where: { id: held.id } });
    const page = await prisma.platformAccount.findUnique({ where: { id: broken.id } });
    const paused = await prisma.platformAccount.findFirst({ where: { brandId: brand.id, name: "抖音来客" } });
    assert.equal(hold?.automationStatus, "risk_hold");
    assert.equal(page?.automationStatus, "page_drift");
    assert.equal(paused?.automationStatus, "paused");
    const types = await prisma.incident.findMany({ where: { resourceId: { in: [held.id, broken.id] } } });
    assert.equal(types.some((item) => item.incidentType === "risk_hold"), true);
    assert.equal(types.some((item) => item.incidentType === "page_drift"), true);
  } finally {
    const created = await prisma.incident.findMany({ where: { openedAt: { gte: started } } });
    const ids = created.map((item) => item.id);
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: ids } } });
    await prisma.incident.deleteMany({ where: { id: { in: ids } } });
    const notes = await prisma.notification.findMany({ where: { dedupKey: { startsWith: "incident:" } } });
    const related = notes.filter((item) => ids.some((id) => item.dedupKey.includes(id)));
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    await prisma.platformAccount.deleteMany({ where: { id: { in: [held.id, broken.id] } } });
    await prisma.$disconnect();
  }
});

test("满 2 小时没有人工回复开一张单，满 8 小时升为严重", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `wait2-${Date.now()}`;
  const savedWebhook = process.env.WECOM_WEBHOOK_URL;
  delete process.env.WECOM_WEBHOOK_URL;
  const restore = () => {
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
  };
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    restore();
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    restore();
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  const inboundAt = new Date(Date.now() - 3 * 60 * 60 * 1000);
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
        messageType: "text",
        contentText: "转人工",
        receivedAt: inboundAt,
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    await prisma.conversation.update({ where: { id: conversationId }, data: { serviceMode: "pending_human", lastInboundAt: inboundAt } });
    const opened = await scanUnrepliedIncidents(prisma, {
      brandId: brand.id,
      workspaceBase: "http://localhost:5173",
      webhookUrl: "https://example.invalid/hook",
      send: async (markdown) => {
        calls.push(markdown);
        return { errcode: 0 };
      },
    });
    assert.equal(opened, 1);
    assert.equal(calls.length, 1);
    assert.match(calls[0] ?? "", /超过 2 小时/);
    assert.match(calls[0] ?? "", new RegExp(`\\[打开工作台接管回复\\]\\(.*/workspace\\?conversation=${conversationId}\\)`));
    const row = await prisma.incident.findFirst({ where: { resourceId: conversationId, incidentType: "takeover_timeout" } });
    assert.equal(row?.severity, "high");
    const again = await scanUnrepliedIncidents(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send: async () => {
        throw new Error("同一张单不应再发");
      },
    });
    assert.equal(again, 0);
    const escalated = await scanUnrepliedIncidents(prisma, {
      brandId: brand.id,
      now: new Date(inboundAt.getTime() + 8 * 60 * 60 * 1000),
      workspaceBase: "http://localhost:5173",
      webhookUrl: "https://example.invalid/hook",
      send: async (markdown) => {
        calls.push(markdown);
        return { errcode: 0 };
      },
    });
    assert.equal(escalated, 1);
    assert.match(calls[1] ?? "", /超过 8 小时/);
    const severe = await prisma.incident.findFirst({ where: { resourceId: conversationId, incidentType: "takeover_timeout" } });
    assert.equal(severe?.severity, "critical");
    const count = await prisma.incident.count({ where: { resourceId: conversationId, incidentType: "takeover_timeout" } });
    assert.equal(count, 1);
    const mode = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { serviceMode: true } });
    assert.equal(mode?.serviceMode, "pending_human");
  } finally {
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    const incidents = await prisma.incident.findMany({ where: { resourceId: { in: ids.length > 0 ? ids : ["00000000-0000-4000-8000-000000000000"] } } });
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: incidents.map((item) => item.id) } } });
    await prisma.incident.deleteMany({ where: { id: { in: incidents.map((item) => item.id) } } });
    const notes = await prisma.notification.findMany({ where: { brandId: brand.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } } });
    const related = notes.filter((item) => ids.includes(String((item.payload as { conversation_id?: string }).conversation_id)));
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
    restore();
    await prisma.$disconnect();
  }
});

test("重复回复、模型不可用、发送积压、订单连续失败都会开单", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `mon-${Date.now()}`;
  const started = new Date();
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过异常集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  resetOrderApiFailures(brand.id);
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "active" },
  });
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
        messageType: "text",
        contentText: "你好",
        receivedAt: new Date(),
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    const conversation = await prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: { account: { include: { platform: true } } },
    });
    const inbound = await prisma.message.findFirst({ where: { conversationId, direction: "in" } });
    assert.ok(inbound);
    for (const text of ["第一句", "第二句"]) {
      const bumped = await prisma.conversation.update({ where: { id: conversationId }, data: { lastSeq: { increment: 1 } } });
      await prisma.message.create({
        data: {
          conversationId,
          platformAccountId: account.id,
          platformConversationKey: conversation.platformConversationKey,
          customerId: conversation.customerId,
          direction: "out",
          senderType: "ai",
          messageType: "text",
          contentText: text,
          seq: bumped.lastSeq,
          dedupFingerprint: messageFingerprint({
            platformCode: "meituan",
            conversationKey: conversation.platformConversationKey,
            direction: "out",
            senderType: "ai",
            text,
          }),
          deliveryStatus: "sent",
          receivedAt: new Date(),
        },
      });
    }
    for (let i = 0; i < 3; i += 1) {
      await prisma.aiRun.create({
        data: {
          conversationId,
          triggerMessageId: inbound.id,
          status: "failed",
          reason: "model_error",
        },
      }).catch(async () => {
        const extra = await prisma.message.create({
          data: {
            conversationId,
            platformAccountId: account.id,
            platformConversationKey: conversation.platformConversationKey,
            customerId: conversation.customerId,
            direction: "in",
            senderType: "customer",
            messageType: "text",
            contentText: `触发${i}`,
            seq: (await prisma.conversation.update({ where: { id: conversationId }, data: { lastSeq: { increment: 1 } } })).lastSeq,
            dedupFingerprint: messageFingerprint({
              platformCode: "meituan",
              conversationKey: conversation.platformConversationKey,
              direction: "in",
              senderType: "customer",
              text: `触发${i}`,
            }),
            deliveryStatus: "received",
            receivedAt: new Date(),
          },
        });
        await prisma.aiRun.create({
          data: { conversationId, triggerMessageId: extra.id, status: "failed", reason: "model_error" },
        });
      });
    }
    await prisma.rpaTask.create({
      data: {
        platformAccountId: account.id,
        taskType: "send",
        payload: { text: "积压" },
        status: "pending",
        createdAt: new Date(Date.now() - 4 * 60 * 1000),
      },
    });
    const opened = await scanMonitorIncidents(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 0 }),
    });
    assert.ok(opened >= 3);
    const types = await prisma.incident.findMany({ where: { openedAt: { gte: started } } });
    assert.equal(types.some((item) => item.incidentType === "duplicate_reply"), true);
    assert.equal(types.some((item) => item.incidentType === "model_unavailable"), true);
    assert.equal(types.some((item) => item.incidentType === "queue_backlog"), true);
    const paused = await prisma.platformAccount.findFirst({ where: { brandId: brand.id, name: "工作台验收" } });
    assert.equal(paused?.automationStatus, "paused");
    const order = await openOrderApiDownIncident(prisma, {
      brandId: brand.id,
      consecutiveFailures: 3,
      webhookUrl: "https://example.invalid/hook",
      send: async () => ({ errcode: 0 }),
    });
    assert.equal(order, "opened");
    const again = await scanMonitorIncidents(prisma, {
      brandId: brand.id,
      webhookUrl: "https://example.invalid/hook",
      send: async () => {
        throw new Error("未关闭的单不应再发");
      },
    });
    assert.equal(again, 0);
  } finally {
    const created = await prisma.incident.findMany({ where: { openedAt: { gte: started } } });
    const ids = created.map((item) => item.id);
    await prisma.incidentEvent.deleteMany({ where: { incidentId: { in: ids } } });
    await prisma.incident.deleteMany({ where: { id: { in: ids } } });
    const notes = await prisma.notification.findMany({ where: { dedupKey: { startsWith: "incident:" } } });
    const related = notes.filter((item) => ids.some((id) => item.dedupKey.includes(id)));
    await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: related.map((item) => item.id) } } });
    await prisma.notification.deleteMany({ where: { id: { in: related.map((item) => item.id) } } });
    await prisma.rpaTask.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const conversationIds = conversations.map((item) => item.id);
    await prisma.aiRun.deleteMany({ where: { conversationId: { in: conversationIds } } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: conversationIds } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: conversationIds } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: conversationIds } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    resetOrderApiFailures(brand.id);
    await prisma.$disconnect();
  }
});
