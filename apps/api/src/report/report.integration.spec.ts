import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { rollupByAgent, rollupByStore } from "@aic/metrics";
import { loadDotEnv } from "../config/env";

loadDotEnv();

test("门店可靠绑定进门店行，客服认领进绩效", async (t) => {
  const prisma = new PrismaClient();
  const stamp = `rpt-${Date.now()}`;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过报表集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const platform = await prisma.platform.findUnique({ where: { code: "meituan" } });
  const store = await prisma.store.findFirst({ where: { brandId: brand?.id } });
  const actor = await prisma.user.findFirst({ where: { brandId: brand?.id, status: "active" } });
  if (!brand || !platform || !store || !actor) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const account = await prisma.platformAccount.create({
    data: { brandId: brand.id, platformId: platform.id, name: stamp, externalAccount: stamp, automationStatus: "paused" },
  });
  const customer = await prisma.customer.create({
    data: { brandId: brand.id, customerNo: stamp, displayName: stamp },
  });
  const identity = await prisma.customerPlatformIdentity.create({
    data: {
      customerId: customer.id,
      platformAccountId: account.id,
      platformCustomerKey: `${stamp}-customer`,
      keySource: "platform",
      confidence: 1,
      identityStatus: "confirmed",
      nickname: stamp,
    },
  });
  const conversation = await prisma.conversation.create({
    data: {
      brandId: brand.id,
      platformAccountId: account.id,
      customerId: customer.id,
      identityId: identity.id,
      platformConversationKey: stamp,
      identityStatus: "confirmed",
      lifecycle: "open",
      serviceMode: "human",
      storeId: store.id,
      storeBindSource: "manual",
      assigneeUserId: actor.id,
    },
  });
  const day = new Date("2026-11-28T00:00:00.000Z");
  const inboundAt = new Date("2026-11-28T04:00:00.000Z");
  const outboundAt = new Date("2026-11-28T04:00:30.000Z");
  try {
    await prisma.businessEvent.createMany({
      data: [
        {
          eventName: "message.inbound.accepted",
          occurredAt: inboundAt,
          statDate: day,
          brandId: brand.id,
          platformCode: "meituan",
          platformAccountId: account.id,
          conversationId: conversation.id,
          customerId: customer.id,
          platformCustomerKey: identity.platformCustomerKey,
          identityStatus: "confirmed",
          storeId: store.id,
          storeBindSource: "manual",
          payload: {},
        },
        {
          eventName: "takeover.claimed",
          occurredAt: inboundAt,
          statDate: day,
          brandId: brand.id,
          platformCode: "meituan",
          platformAccountId: account.id,
          conversationId: conversation.id,
          customerId: customer.id,
          platformCustomerKey: identity.platformCustomerKey,
          identityStatus: "confirmed",
          storeId: store.id,
          storeBindSource: "manual",
          agentUserId: actor.id,
          payload: {},
        },
        {
          eventName: "message.outbound.sent",
          occurredAt: outboundAt,
          statDate: day,
          brandId: brand.id,
          platformCode: "meituan",
          platformAccountId: account.id,
          conversationId: conversation.id,
          customerId: customer.id,
          platformCustomerKey: identity.platformCustomerKey,
          identityStatus: "confirmed",
          storeId: store.id,
          storeBindSource: "manual",
          agentUserId: actor.id,
          payload: { sender_type: "human" },
        },
        {
          eventName: "message.inbound.accepted",
          occurredAt: inboundAt,
          statDate: day,
          brandId: brand.id,
          platformCode: "meituan",
          platformAccountId: account.id,
          conversationId: conversation.id,
          customerId: customer.id,
          platformCustomerKey: `${stamp}-loose`,
          identityStatus: "confirmed",
          storeId: null,
          storeBindSource: "none",
          payload: {},
        },
      ],
    });
    const rows = await prisma.businessEvent.findMany({
      where: { platformAccountId: account.id, statDate: day },
      select: {
        eventName: true,
        platformCode: true,
        platformAccountId: true,
        platformCustomerKey: true,
        identityStatus: true,
        conversationId: true,
        occurredAt: true,
        storeId: true,
        storeBindSource: true,
        agentUserId: true,
        payload: true,
      },
    });
    const stores = rollupByStore(rows);
    assert.equal(stores.attributed.length, 1);
    assert.equal(stores.attributed[0]?.store_id, store.id);
    assert.equal(stores.attributed[0]?.counts.consult_customers, 1);
    assert.equal(stores.attributed[0]?.counts.human_served_customers, 1);
    assert.equal(stores.unattributed.consult_customers, 1);
    assert.equal(stores.coverage, 0.5);
    const agents = rollupByAgent(rows);
    assert.equal(agents.length, 1);
    assert.equal(agents[0]?.agent_user_id, actor.id);
    assert.equal(agents[0]?.counts.served_customers, 1);
    assert.equal(agents[0]?.counts.takeover_claims, 1);
    assert.equal(agents[0]?.counts.avg_first_response_seconds, 30);
  } finally {
    await prisma.businessEvent.deleteMany({ where: { platformAccountId: account.id } });
    await prisma.conversation.delete({ where: { id: conversation.id } });
    await prisma.customerPlatformIdentity.delete({ where: { id: identity.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
    await prisma.platformAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  }
});
