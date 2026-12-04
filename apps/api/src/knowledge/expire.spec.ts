import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { expireKnowledgeVersions } from "./expire";

test("到期版本会下线片段并标成已替换", async (t) => {
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    await prisma.$disconnect();
    t.skip("没有数据库");
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { code: "default" } });
  const author = await prisma.user.findFirst({ where: { brandId: brand?.id } });
  if (!brand || !author) {
    await prisma.$disconnect();
    t.skip("缺少种子数据");
    return;
  }
  const stamp = `expire-${Date.now()}`;
  const document = await prisma.knowledgeDocument.create({
    data: {
      brandId: brand.id,
      category: "话术",
      title: stamp,
      status: "uploaded",
      createdBy: author.id,
      versions: {
        create: {
          versionNo: 1,
          status: "published",
          bodyText: "过期内容不应再被检索。",
          publishedAt: new Date(),
          validTo: new Date(Date.now() - 60_000),
        },
      },
    },
    include: { versions: true },
  });
  const versionId = document.versions[0]!.id;
  const chunk = await prisma.knowledgeChunk.create({
    data: { versionId, seq: 0, bodyText: "过期内容不应再被检索。", searchable: true },
  });
  try {
    const result = await expireKnowledgeVersions(prisma);
    assert.ok(result.expired_versions >= 1);
    const version = await prisma.knowledgeDocumentVersion.findUnique({ where: { id: versionId } });
    const updated = await prisma.knowledgeChunk.findUnique({ where: { id: chunk.id } });
    assert.equal(version?.status, "superseded");
    assert.equal(updated?.searchable, false);
  } finally {
    await prisma.knowledgeChunk.deleteMany({ where: { versionId } });
    await prisma.knowledgeDocumentVersion.deleteMany({ where: { documentId: document.id } });
    await prisma.knowledgeDocument.delete({ where: { id: document.id } });
    await prisma.$disconnect();
  }
});
