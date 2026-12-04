import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";

@Injectable()
export class AgentService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(actor: AuthUser) {
    const users = await this.prisma.user.findMany({
      where: {
        brandId: actor.brandId,
        status: "active",
        roles: { some: { role: { code: { in: ["agent", "supervisor", "super_admin", "system_admin"] } } } },
      },
      select: {
        id: true,
        name: true,
        email: true,
        agentProfile: true,
        assignedConversations: { where: { lifecycle: "open" }, select: { id: true } },
      },
      orderBy: { name: "asc" },
    });
    return {
      items: users.map((user) => ({
        user_id: user.id,
        name: user.name,
        email: user.email,
        presence: user.agentProfile?.presence ?? "offline",
        max_concurrent: user.agentProfile?.maxConcurrent ?? 10,
        last_seen_at: user.agentProfile?.lastSeenAt ?? null,
        open_conversations: user.assignedConversations.length,
      })),
    };
  }

  async patch(actor: AuthUser, userId: string, maxConcurrent: number) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 100) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "最大并发须在 1 到 100 之间");
    }
    const user = await this.prisma.user.findFirst({ where: { id: userId, brandId: actor.brandId } });
    if (!user) throw new ApiException(HttpStatus.NOT_FOUND, "user_not_found", "客服不存在");
    const profile = await this.prisma.agentProfile.upsert({
      where: { userId },
      create: { userId, brandId: actor.brandId, maxConcurrent, presence: "offline" },
      update: { maxConcurrent },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "agent.update",
        objectType: "agent_profile",
        objectId: userId,
        summary: { max_concurrent: maxConcurrent },
        ip: null,
      },
    });
    return {
      user_id: userId,
      presence: profile.presence,
      max_concurrent: profile.maxConcurrent,
      last_seen_at: profile.lastSeenAt,
    };
  }
}
