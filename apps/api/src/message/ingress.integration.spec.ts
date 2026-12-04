import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../config/env";
import { acceptIngressBatch } from "./ingress";

loadDotEnv();

test("重放只入库一次，隔两分钟的相同内容会再入库，关闭后按策略重开", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `phase2-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过入库集成测试");
    return;
  }
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!platform) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const brand = await prisma.brand.create({
    data: { code: stamp, name: stamp, aiReplyPolicy: { create: { audience: "all" } } },
  });
  const account = await prisma.platformAccount.create({
    data: {
      brandId: brand.id,
      platformId: platform.id,
      name: stamp,
      externalAccount: stamp,
      automationStatus: "paused",
    },
  });
  const base = {
    platformConversationKey: stamp,
    platformCustomerKey: `${stamp}-customer`,
    identityLevel: "strong" as const,
    nickname: "测试客户",
    direction: "in" as const,
    senderType: "customer" as const,
    messageType: "text",
    contentText: "在吗",
  };
  const firstAt = new Date("2026-11-27T03:00:00.000Z");
  try {
    const first = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{ ...base, clientItemId: "1", receivedAt: firstAt }],
    });
    assert.equal(first[0]?.outcome, "accepted");
    const replay = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{ ...base, clientItemId: "2", receivedAt: new Date(firstAt.getTime() + 10_000) }],
    });
    assert.equal(replay[0]?.outcome, "duplicate");
    const later = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{ ...base, clientItemId: "3", receivedAt: new Date(firstAt.getTime() + 120_000) }],
    });
    assert.equal(later[0]?.outcome, "accepted");
    const count = await prisma.message.count({ where: { conversationId: first[0]?.conversationId } });
    assert.equal(count, 2);

    await prisma.conversation.update({
      where: { id: first[0]!.conversationId },
      data: { lifecycle: "closed", resolution: "resolved", reopenPolicy: "ai" },
    });
    const reopened = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{ ...base, clientItemId: "4", contentText: "还在吗", receivedAt: new Date(firstAt.getTime() + 300_000) }],
    });
    assert.equal(reopened[0]?.conversationId, first[0]?.conversationId);
    const conversation = await prisma.conversation.findUnique({ where: { id: first[0]!.conversationId } });
    assert.equal(conversation?.lifecycle, "open");
    assert.equal(conversation?.serviceMode, "ai");
    assert.equal(conversation?.summaryText, "还在吗");
  } finally {
    const conversations = await prisma.conversation.findMany({ where: { platformConversationKey: stamp } });
    const ids = conversations.map((item) => item.id);
    if (ids.length > 0) {
      await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.businessEvent.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.message.deleteMany({ where: { conversationId: { in: ids } } });
      await prisma.conversation.deleteMany({ where: { id: { in: ids } } });
    }
    const identity = await prisma.customerPlatformIdentity.findFirst({
      where: { platformAccountId: account.id, platformCustomerKey: `${stamp}-customer` },
    });
    if (identity) {
      await prisma.customerPlatformIdentity.delete({ where: { id: identity.id } });
      await prisma.customer.delete({ where: { id: identity.customerId } }).catch(() => undefined);
    }
    await prisma.platformAccount.delete({ where: { id: account.id } }).catch(() => undefined);
    await prisma.aiReplyWhitelistEntry.deleteMany({ where: { brandId: brand.id } });
    await prisma.aiReplyPolicy.delete({ where: { brandId: brand.id } }).catch(() => undefined);
    await prisma.brand.delete({ where: { id: brand.id } }).catch(() => undefined);
    await prisma.$disconnect();
  }
});

test("白名单里的昵称进入 AI，名单外不处理", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `allow-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过白名单集成测试");
    return;
  }
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  if (!platform) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const brand = await prisma.brand.create({
    data: {
      code: stamp,
      name: stamp,
      aiReplyPolicy: { create: { audience: "whitelist", entries: { create: { name: "试点客户" } } } },
    },
  });
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  try {
    const listed = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "1",
        platformConversationKey: `${stamp}-yes`,
        platformCustomerKey: `${stamp}-yes`,
        identityLevel: "nickname_only",
        nickname: "试点客户",
        direction: "in",
        senderType: "customer",
        messageType: "text",
        contentText: "在吗",
        receivedAt: new Date(),
      }],
    });
    const outsider = await acceptIngressBatch(prisma, {
      platformAccountId: account.id,
      items: [{
        clientItemId: "2",
        platformConversationKey: `${stamp}-no`,
        platformCustomerKey: `${stamp}-no`,
        identityLevel: "strong",
        nickname: "路人",
        direction: "in",
        senderType: "customer",
        messageType: "text",
        contentText: "在吗",
        receivedAt: new Date(),
      }],
    });
    const yes = await prisma.conversation.findUnique({ where: { id: listed[0]!.conversationId } });
    const outsiderCount = await prisma.conversation.count({ where: { platformConversationKey: `${stamp}-no` } });
    assert.equal(listed[0]?.outcome, "accepted");
    assert.equal(yes?.serviceMode, "ai");
    assert.equal(outsider[0]?.outcome, "skipped");
    assert.equal(outsiderCount, 0);
  } finally {
    const conversations = await prisma.conversation.findMany({ where: { platformAccountId: account.id } });
    const ids = conversations.map((item) => item.id);
    await prisma.takeoverTask.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.conversationStateLog.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.message.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.conversation.deleteMany({ where: { platformAccountId: account.id } });
    const identities = await prisma.customerPlatformIdentity.findMany({ where: { platformAccountId: account.id } });
    await prisma.customerPlatformIdentity.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.customer.deleteMany({ where: { id: { in: identities.map((item) => item.customerId) } } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.aiReplyWhitelistEntry.deleteMany({ where: { brandId: brand.id } });
    await prisma.aiReplyPolicy.delete({ where: { brandId: brand.id } });
    await prisma.brand.delete({ where: { id: brand.id } });
    await prisma.$disconnect();
  }
});
