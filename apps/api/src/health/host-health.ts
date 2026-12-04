import type { PrismaClient } from "@prisma/client";
import { openAccountIncident } from "../incident/scan";
import { checkDiskSpace } from "./disk";

/**
 * 采一帧磁盘快照。使用率到 80% 开高优先级异常。
 * 同一品牌未关闭的磁盘单不重复开。
 */
export async function recordDiskHealth(
  db: PrismaClient,
  input: { brandId: string; targetPath?: string; webhookUrl?: string; send?: (markdown: string) => Promise<unknown> },
): Promise<{ status: string; used_ratio: number | null }> {
  const disk = await checkDiskSpace(input.targetPath ?? process.cwd());
  const status = disk.usedRatio === null ? "unknown" : disk.usedRatio >= 0.8 ? "critical" : disk.usedRatio >= 0.7 ? "warn" : "ok";
  await db.healthSnapshot.create({
    data: {
      brandId: input.brandId,
      kind: "disk",
      status,
      detail: { path: disk.path, free_bytes: disk.freeBytes, total_bytes: disk.totalBytes, used_ratio: disk.usedRatio },
    },
  });
  if (status === "critical") {
    await openAccountIncident(db, {
      brandId: input.brandId,
      dedupKey: `brand:${input.brandId}:disk_pressure`,
      incidentType: "disk_pressure",
      severity: "high",
      title: "磁盘使用超过 80%",
      detail: `路径 ${disk.path} 使用率约 ${Math.round((disk.usedRatio ?? 0) * 100)}%`,
      resourceType: "host",
      resourceId: input.brandId,
      webhookUrl: input.webhookUrl,
      send: input.send,
    });
  }
  return { status, used_ratio: disk.usedRatio };
}
