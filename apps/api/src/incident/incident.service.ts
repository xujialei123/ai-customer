import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";
import { recordDiskHealth } from "../health/host-health";
import { WecomSettingsService } from "../settings/wecom-settings.service";
import { resolveIncident, scanMonitorIncidents } from "./scan";

@Injectable()
export class IncidentService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WecomSettingsService) private readonly wecom: WecomSettingsService,
  ) {}

  /** 未关闭的在前。心跳恢复后的单也还在这里。打开时顺手扫重复回复、模型和积压，并采一帧磁盘。 */
  async list(actor: AuthUser) {
    const webhookUrl = await this.wecom.resolveForBrand(actor.brandId);
    await scanMonitorIncidents(this.prisma, {
      brandId: actor.brandId,
      webhookUrl,
    });
    await recordDiskHealth(this.prisma, {
      brandId: actor.brandId,
      webhookUrl,
    });
    const rows = await this.prisma.incident.findMany({
      where: { brandId: actor.brandId },
      orderBy: [{ status: "asc" }, { openedAt: "desc" }],
      take: 50,
      include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    const rank: Record<string, number> = { open: 0, acknowledged: 1, resolved: 2 };
    rows.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || b.openedAt.getTime() - a.openedAt.getTime());
    return {
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        severity: row.severity,
        title: row.title,
        incident_type: row.incidentType,
        opened_at: row.openedAt,
        latest: row.events[0]?.message ?? "",
      })),
    };
  }

  async detail(actor: AuthUser, incidentId: string) {
    const row = await this.prisma.incident.findFirst({
      where: { id: incidentId, brandId: actor.brandId },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "incident_not_found", "异常单不存在");
    return {
      id: row.id,
      status: row.status,
      severity: row.severity,
      title: row.title,
      incident_type: row.incidentType,
      resource_type: row.resourceType,
      resource_id: row.resourceId,
      opened_at: row.openedAt,
      resolved_at: row.resolvedAt,
      events: row.events.map((item) => ({
        id: item.id,
        kind: item.kind,
        message: item.message,
        created_at: item.createdAt,
      })),
    };
  }

  resolve(actor: AuthUser, incidentId: string, note: string) {
    return resolveIncident(this.prisma, { brandId: actor.brandId, incidentId, note });
  }
}
