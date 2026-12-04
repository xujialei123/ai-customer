import { Inject, Injectable } from "@nestjs/common";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: { action?: string; object_type?: string; actor_user_id?: string }) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        brandId: actor.brandId,
        ...(query.action ? { action: query.action } : {}),
        ...(query.object_type ? { objectType: query.object_type } : {}),
        ...(query.actor_user_id ? { actorUserId: query.actor_user_id } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { actor: { select: { id: true, name: true, email: true } } },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        object_type: row.objectType,
        object_id: row.objectId,
        summary: row.summary,
        ip: row.ip,
        created_at: row.createdAt,
        actor: row.actor ? { id: row.actor.id, name: row.actor.name, email: row.actor.email } : null,
      })),
    };
  }
}
