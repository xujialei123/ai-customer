import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../config/env";
import { acceptIngressBatch } from "./ingress";
import { messageFingerprint } from "@aic/contracts";
import { claimConversation, closeIdleAiConversations, createHumanReply, releaseStaleAssignees, returnConversationToAi, transferConversation } from "./reply";

loadDotEnv();

test("未接管不能发送，接管后同一幂等键只生成一条待发送", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `desk-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过工作台集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  const actor = await prisma.user.findFirst({ where: { brandId: brand?.id } });
  if (!brand || !platform || !actor) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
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
        contentText: "衣服好了吗",
        receivedAt: new Date(),
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    await assert.rejects(
      () => createHumanReply(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id, text: "还在洗", idempotencyKey: `${stamp}-key` }),
      /需先接管|待认领/,
    );
    await claimConversation(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id });
    const first = await createHumanReply(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id, text: "还在洗", idempotencyKey: `${stamp}-key` });
    const second = await createHumanReply(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id, text: "还在洗", idempotencyKey: `${stamp}-key` });
    assert.equal(first.id, second.id);
    assert.equal(first.delivery_status, "pending");
    const stored = await prisma.message.findUnique({ where: { id: first.id } });
    assert.notEqual(stored?.deliveryStatus, "sent");
    const task = await prisma.rpaTask.findFirst({ where: { messageId: first.id } });
    assert.ok(task);
    const payload = task.payload as { nickname?: string; platform_code?: string; text?: string };
    assert.equal(payload.nickname, "AXw710416874");
    assert.equal(payload.platform_code, "meituan");
    assert.equal(payload.text, "还在洗");
  } finally {
    await prisma.rpaTask.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  }
});

test("转交后原处理人不能发，交还后投诉消息不会补回复", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `hand-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过工作台集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  const actor = await prisma.user.findFirst({ where: { brandId: brand?.id, status: "active" } });
  if (!brand || !platform || !actor) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const other = await prisma.user.create({
    data: { brandId: brand.id, name: "转交抽查", email: `${stamp}@example.com`, passwordHash: "not-a-login", status: "active" },
  });
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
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
        contentText: "我要投诉",
        receivedAt: new Date(),
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    await claimConversation(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id });
    await assert.rejects(
      () => claimConversation(prisma, { brandId: brand.id, conversationId, actorUserId: other.id }),
      /当前处理人不是你/,
    );
    await transferConversation(prisma, {
      brandId: brand.id,
      conversationId,
      actorUserId: actor.id,
      targetUserId: other.id,
      supervisor: false,
    });
    await assert.rejects(
      () => createHumanReply(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id, text: "收到", idempotencyKey: `${stamp}-old` }),
      /需先接管/,
    );
    await prisma.takeoverTask.create({
      data: { conversationId, reasonCode: "complaint", status: "processing", assigneeUserId: other.id },
    });
    await assert.rejects(
      () => returnConversationToAi(prisma, { brandId: brand.id, conversationId, actorUserId: other.id, note: "", supervisor: false }),
      /要写明交还原因/,
    );
    await returnConversationToAi(prisma, { brandId: brand.id, conversationId, actorUserId: other.id, note: "已核对，不是有效投诉", supervisor: false });
    const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
    assert.equal(conversation?.serviceMode, "ai");
    assert.equal(conversation?.assigneeUserId, null);
    const task = await prisma.takeoverTask.findFirst({ where: { conversationId, completionAction: "return_to_ai" } });
    assert.equal(task?.status, "done");
    assert.ok(task?.triggerMessageId);
    const outbound = await prisma.message.count({ where: { conversationId, direction: "out" } });
    assert.equal(outbound, 0);
  } finally {
    await prisma.rpaTask.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    await prisma.aiRun.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.user.delete({ where: { id: other.id } });
    await prisma.$disconnect();
  }
});

test("满 4 小时没有人工回复就放回待接管，已回复的不动", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `rel-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过工作台集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  const actor = await prisma.user.findFirst({ where: { brandId: brand?.id, status: "active" } });
  if (!brand || !platform || !actor) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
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
        contentText: "还在吗",
        receivedAt: new Date(Date.now() - 5 * 60 * 60 * 1000),
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    await claimConversation(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id });
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastInboundAt: new Date(Date.now() - 5 * 60 * 60 * 1000) },
    });
    const released = await releaseStaleAssignees(prisma, brand.id);
    assert.ok(released >= 1);
    const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
    assert.equal(conversation?.serviceMode, "pending_human");
    assert.equal(conversation?.assigneeUserId, null);
    await claimConversation(prisma, { brandId: brand.id, conversationId, actorUserId: actor.id });
    await createHumanReply(prisma, {
      brandId: brand.id,
      conversationId,
      actorUserId: actor.id,
      text: "在的",
      idempotencyKey: `${stamp}-reply`,
    });
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastInboundAt: new Date(Date.now() - 5 * 60 * 60 * 1000) },
    });
    await releaseStaleAssignees(prisma, brand.id);
    const kept = await prisma.conversation.findUnique({ where: { id: conversationId } });
    assert.equal(kept?.serviceMode, "human");
    assert.equal(kept?.assigneeUserId, actor.id);
  } finally {
    await prisma.rpaTask.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    await prisma.aiRun.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  }
});

test("全程 AI 且出站已送达才在 30 分钟后关闭，人工回复的不关", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `idle-${Date.now()}`;
  const liveIds = ["72f3a117-6a30-46ea-b234-db4a6061d09d", "5752863a-efff-4ed1-9255-9c47168e5e63"];
  const savedWebhook = process.env.WECOM_WEBHOOK_URL;
  delete process.env.WECOM_WEBHOOK_URL;
  const restoreWebhook = () => {
    if (savedWebhook === undefined) delete process.env.WECOM_WEBHOOK_URL;
    else process.env.WECOM_WEBHOOK_URL = savedWebhook;
  };
  const started = new Date();
  let accountId = "";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    restoreWebhook();
    await prisma.$disconnect();
    t.skip("没有数据库，跳过工作台集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!brand || !platform) {
    restoreWebhook();
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const before = await prisma.conversation.findMany({ where: { id: { in: liveIds } } });
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  accountId = account.id;
  const old = new Date(Date.now() - 40 * 60 * 1000);
  try {
    const accepted = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: ["ok", "human", "fresh", "fail", "pending"].map((kind) => ({
        clientItemId: kind,
        platformConversationKey: `${stamp}-${kind}`,
        platformCustomerKey: `${stamp}-${kind}`,
        identityLevel: "strong" as const,
        nickname: "AXw710416874",
        direction: "in" as const,
        senderType: "customer",
        messageType: "text",
        contentText: "你好",
        receivedAt: kind === "fresh" ? new Date() : old,
      })),
    });
    const idOf = (kind: string) => accepted.find((item) => item.clientItemId === kind)?.conversationId;
    const okId = idOf("ok");
    const humanId = idOf("human");
    const freshId = idOf("fresh");
    const failId = idOf("fail");
    const pendingId = idOf("pending");
    assert.ok(okId && humanId && freshId && failId && pendingId);
    const addOutbound = async (conversationId: string, senderType: string, deliveryStatus: string, text: string) => {
      const current = await prisma.conversation.update({
        where: { id: conversationId },
        data: { lastSeq: { increment: 1 } },
        include: { account: { include: { platform: true } } },
      });
      await prisma.message.create({
        data: {
          conversationId,
          platformAccountId: current.platformAccountId,
          platformConversationKey: current.platformConversationKey,
          customerId: current.customerId,
          direction: "out",
          senderType,
          messageType: "text",
          contentText: text,
          seq: current.lastSeq,
          dedupFingerprint: messageFingerprint({
            platformCode: current.account.platform.code,
            conversationKey: current.platformConversationKey,
            direction: "out",
            senderType,
            text,
          }),
          deliveryStatus,
          receivedAt: new Date(),
        },
      });
    };
    await addOutbound(okId, "ai", "sent", "在的，请问有什么可以帮您？");
    await addOutbound(humanId, "human", "sent", "人工回过");
    await addOutbound(freshId, "ai", "sent", "刚回复");
    await addOutbound(failId, "ai", "sent", "查单失败的回复");
    await addOutbound(pendingId, "ai", "pending", "还没发出去");
    const failInbound = await prisma.message.findFirst({ where: { conversationId: failId, direction: "in" } });
    assert.ok(failInbound);
    await prisma.aiRun.create({
      data: { conversationId: failId, triggerMessageId: failInbound.id, status: "failed", reason: "order_lookup_failed" },
    });
    const closed = await closeIdleAiConversations(prisma, brand.id);
    assert.equal(closed.length, 2);
    const ok = await prisma.conversation.findUnique({ where: { id: okId } });
    const human = await prisma.conversation.findUnique({ where: { id: humanId } });
    const fresh = await prisma.conversation.findUnique({ where: { id: freshId } });
    const fail = await prisma.conversation.findUnique({ where: { id: failId } });
    const pending = await prisma.conversation.findUnique({ where: { id: pendingId } });
    assert.equal(ok?.lifecycle, "closed");
    assert.equal(ok?.closeReason, "ai_idle_timeout");
    assert.equal(ok?.resolution, "resolved");
    assert.equal(ok?.reopenPolicy, "ai");
    assert.equal(human?.lifecycle, "open");
    assert.equal(fresh?.lifecycle, "open");
    assert.equal(pending?.lifecycle, "open");
    assert.equal(fail?.lifecycle, "closed");
    assert.equal(fail?.resolution, "unresolved");
    assert.equal(fail?.reopenPolicy, "human");
    const live = await prisma.conversation.findMany({ where: { id: { in: liveIds } } });
    assert.equal(live.every((row) => row.lifecycle === "open"), true);
    const again = await closeIdleAiConversations(prisma, brand.id);
    assert.equal(again.length, 0);
  } finally {
    if (accountId) {
      await prisma.rpaTask.deleteMany({ where: { platformAccountId: accountId } });
      await prisma.message.deleteMany({ where: { platformAccountId: accountId } });
      await prisma.businessEvent.deleteMany({ where: { platformAccountId: accountId } });
      const conversations = await prisma.conversation.findMany({ where: { platformAccountId: accountId } });
      const ids = conversations.map((item) => item.id);
      await prisma.aiRun.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.conversationRead.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.conversation.deleteMany({ where: { platformAccountId: accountId } });
      const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: accountId } });
      await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: accountId } });
      await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
      await prisma.platformAccount.delete({ where: { id: accountId } });
    }
    await prisma.conversationStateLog.deleteMany({
      where: { conversationId: { in: liveIds }, reasonCode: "ai_idle_timeout", createdAt: { gte: started } },
    });
    const current = await prisma.conversation.findMany({ where: { id: { in: liveIds } } });
    for (const row of before) {
      const nowRow = current.find((item) => item.id === row.id);
      if (!nowRow || nowRow.lifecycle === row.lifecycle) continue;
      await prisma.conversation.update({
        where: { id: row.id },
        data: {
          lifecycle: row.lifecycle,
          serviceMode: row.serviceMode,
          resolution: row.resolution,
          closeReason: row.closeReason,
          reopenPolicy: row.reopenPolicy,
          version: row.version,
        },
      });
    }
    restoreWebhook();
    await prisma.$disconnect();
  }
});
