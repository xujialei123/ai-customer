import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../config/env";
import { acceptIngressBatch } from "../message/ingress";
import { applyAck, applyClaim, ClaimRejected } from "./claim";
import { renewAccountLease } from "./lease";

loadDotEnv();

test("第二台边端不能接过租约，占坑未确认气泡不会记成已发送", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `phase3-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过边端集成测试");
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
  const first = await prisma.rpaWorker.create({
    data: { brandId: brand.id, code: `${stamp}-a`, name: stamp, role: "active", snapshot: {} },
  });
  const second = await prisma.rpaWorker.create({
    data: { brandId: brand.id, code: `${stamp}-b`, name: `${stamp}-b`, role: "active", snapshot: {} },
  });
  const now = new Date();
  try {
    assert.equal(await renewAccountLease(prisma, { platformAccountId: account.id, workerId: first.id, now }), "held");
    assert.equal(
      await renewAccountLease(prisma, { platformAccountId: account.id, workerId: second.id, now: new Date(now.getTime() + 1000) }),
      "blocked",
    );
    const blocked = await prisma.platformAccount.findUnique({ where: { id: account.id } });
    assert.equal(blocked?.automationStatus, "risk_hold");

    const accepted = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "1",
        platformConversationKey: stamp,
        platformCustomerKey: `${stamp}-customer`,
        identityLevel: "strong",
        nickname: "测试客户",
        direction: "in",
        senderType: "customer",
        messageType: "text",
        contentText: "在吗",
        receivedAt: now,
      }],
    });
    const conversationId = accepted[0]?.conversationId;
    assert.ok(conversationId);
    const outbound = await prisma.message.create({
      data: {
        conversationId,
        platformAccountId: account.id,
        platformConversationKey: stamp,
        direction: "out",
        senderType: "human",
        messageType: "text",
        contentText: "在的",
        seq: 2,
        dedupFingerprint: `${stamp}-out`,
        deliveryStatus: "pending",
        receivedAt: now,
      },
    });
    assert.equal(await applyClaim(prisma, outbound.id, now), "claim");
    assert.equal(await applyClaim(prisma, outbound.id, new Date(now.getTime() + 1000)), "skip");
    const claiming = await prisma.message.findUnique({ where: { id: outbound.id } });
    assert.equal(claiming?.attemptCount, 1);
    assert.equal(claiming?.deliveryStatus, "claiming");

    await prisma.message.update({
      where: { id: outbound.id },
      data: { claimedAt: new Date(now.getTime() - 21_000) },
    });
    assert.equal(await applyClaim(prisma, outbound.id, new Date(now.getTime() + 21_000)), "takeover");

    await assert.rejects(() => applyAck(prisma, { messageId: outbound.id, result: "sent", bubbleSeen: false }), ClaimRejected);
    const unconfirmed = await prisma.message.findUnique({ where: { id: outbound.id } });
    assert.notEqual(unconfirmed?.deliveryStatus, "sent");
    assert.equal(await applyAck(prisma, { messageId: outbound.id, result: "sent", bubbleSeen: true }), "sent");
  } finally {
    await prisma.accountSessionLease.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.rpaTask.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: conversations.map((item) => item.id) } } });
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: conversations.map((item) => item.id) } } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.rpaWorker.deleteMany({ where: { id: { in: [first.id, second.id] } } });
    await prisma.$disconnect();
  }
});
