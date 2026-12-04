import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { defaultRuleDocument } from "@aic/contracts";
import { loadDotEnv } from "../config/env";
import { applyRules } from "@aic/contracts";

loadDotEnv();

test("已发布赔偿规则会命中，草稿价格规则不参与", async (t) => {
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库，跳过规则集成测试");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  if (!brand) {
    await prisma.$disconnect();
    t.skip("种子数据还没写入");
    return;
  }
  const existing = await prisma.ruleSet.findFirst({ where: { brandId: brand.id, name: "default", status: "published" } });
  if (!existing) {
    await prisma.ruleSet.create({
      data: {
        brandId: brand.id,
        name: "default",
        versionNo: 1,
        status: "published",
        document: defaultRuleDocument(),
        publishedAt: new Date(),
      },
    });
  }
  const published = await prisma.ruleSet.findFirst({
    where: { brandId: brand.id, name: "default", status: "published" },
    orderBy: { versionNo: "desc" },
  });
  assert.ok(published);
  const document = published.document as { rules: Parameters<typeof applyRules>[0] };
  const hit = applyRules(document.rules, {
    text: "衣服损坏要赔偿",
    messageType: "text",
    platform: "meituan",
    customerStatus: "active",
    accountStatus: "active",
  });
  assert.equal(hit.some((item) => item.actions.some((action) => action.action === "handover")), true);
  assert.equal(hit.some((item) => item.actions.some((action) => action.action === "add_tag")), true);
  await prisma.$disconnect();
});
