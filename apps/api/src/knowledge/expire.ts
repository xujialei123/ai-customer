/**
 * 到期知识下线。有效期结束后片段不再可搜，版本标成 superseded。
 * AI worker 定时调用，API 进程也可以手动触发。
 */
import type { PrismaClient } from "@prisma/client";

export async function expireKnowledgeVersions(
  db: PrismaClient,
  now = new Date(),
): Promise<{ expired_versions: number; chunks_disabled: number }> {
  const expired = await db.knowledgeDocumentVersion.findMany({
    where: {
      status: "published",
      validTo: { lte: now },
    },
    select: { id: true },
    take: 200,
  });
  if (expired.length === 0) return { expired_versions: 0, chunks_disabled: 0 };
  const ids = expired.map((row) => row.id);
  const chunks = await db.knowledgeChunk.updateMany({
    where: { versionId: { in: ids }, searchable: true },
    data: { searchable: false },
  });
  await db.knowledgeDocumentVersion.updateMany({
    where: { id: { in: ids } },
    data: { status: "superseded" },
  });
  return { expired_versions: ids.length, chunks_disabled: chunks.count };
}
