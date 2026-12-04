/**
 * 写入预置品牌、权限、角色和两个平台。
 * 重复执行不会重置已有管理员密码。
 * 放在 API 工程里，是因为种子要使用同一套 Prisma Client 和密码哈希。
 */
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { PERMISSIONS, ROLE_PRESETS } from "@aic/contracts";
import { loadDotEnv } from "./config/env";

loadDotEnv();

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const brand = await prisma.brand.upsert({
    where: { code: "default" },
    update: {},
    create: { code: "default", name: "默认品牌", status: "active" },
  });

  for (const item of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: item.code },
      update: { description: item.description },
      create: { code: item.code, description: item.description },
    });
  }

  for (const preset of ROLE_PRESETS) {
    const role = await prisma.role.upsert({
      where: { brandId_code: { brandId: brand.id, code: preset.code } },
      update: { name: preset.name },
      create: { brandId: brand.id, code: preset.code, name: preset.name },
    });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const permissions = await prisma.permission.findMany({ where: { code: { in: [...preset.permissions] } } });
    await prisma.rolePermission.createMany({
      data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
    });
  }

  await prisma.platform.upsert({
    where: { code: "meituan" },
    update: { name: "美团" },
    create: { code: "meituan", name: "美团" },
  });
  const douyinPlatform = await prisma.platform.upsert({
    where: { code: "douyin" },
    update: { name: "抖音" },
    create: { code: "douyin", name: "抖音" },
  });
  // 指纹占位。边端可识别相关标签，第一期不收发；真实接入见 docs/progress/新平台接入清单.md。
  await prisma.platform.upsert({
    where: { code: "kuaishou" },
    update: { name: "快手" },
    create: { code: "kuaishou", name: "快手" },
  });
  // 外部编号只是本机占位，不写来客地址里的真实账号。重复执行不改已经暂停或恢复过的状态。
  await prisma.platformAccount.upsert({
    where: { platformId_externalAccount: { platformId: douyinPlatform.id, externalAccount: "local-douyin" } },
    update: {},
    create: {
      brandId: brand.id,
      platformId: douyinPlatform.id,
      name: "抖音来客",
      externalAccount: "local-douyin",
      automationStatus: "paused",
    },
  });

  // 生产只有一台边端。冷备先停用，重复执行种子时不把已经在线的本机改回离线。
  await prisma.rpaWorker.upsert({
    where: { brandId_code: { brandId: brand.id, code: "primary" } },
    update: {},
    create: { brandId: brand.id, code: "primary", name: "本机边端", role: "active", status: "offline", snapshot: {} },
  });
  await prisma.rpaWorker.upsert({
    where: { brandId_code: { brandId: brand.id, code: "standby" } },
    update: {},
    create: { brandId: brand.id, code: "standby", name: "冷备", role: "standby", status: "disabled", snapshot: {} },
  });

  // 已保存过的范围不要被种子改回去。第一次才是白名单，避免测试时所有客户都进 AI。
  await prisma.aiReplyPolicy.upsert({
    where: { brandId: brand.id },
    update: {},
    create: { brandId: brand.id, audience: "whitelist" },
  });
  // 沿用旧边端试运行的三个昵称。美团两条、抖音一条，这里按昵称合并，重复执行不覆盖已有名单。
  const trialNames = ["AXw710416874", "QdN473687011", "徐😏😏"];
  await prisma.aiReplyWhitelistEntry.createMany({
    data: trialNames.map((name) => ({ brandId: brand.id, name })),
    skipDuplicates: true,
  });

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("未设置 SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD，跳过管理员");
    return;
  }
  const existing = await prisma.user.findUnique({ where: { brandId_email: { brandId: brand.id, email } } });
  if (existing) {
    console.log("管理员已存在，不修改密码");
    return;
  }
  const superAdmin = await prisma.role.findUnique({
    where: { brandId_code: { brandId: brand.id, code: "super_admin" } },
  });
  if (!superAdmin) throw new Error("超级管理员角色没有写入");
  await prisma.user.create({
    data: {
      brandId: brand.id,
      name: "超级管理员",
      email,
      passwordHash: await hash(password, 12),
      roles: { create: [{ roleId: superAdmin.id }] },
    },
  });
  console.log("已创建超级管理员。密码只来自环境变量，这里不打印。");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
