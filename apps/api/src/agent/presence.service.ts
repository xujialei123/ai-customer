/**
 * 客服自己切换 online / busy / offline。
 * 断线不会在这里自动改，工时只信状态日志。
 */
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { workSecondsInWindow } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

const ALLOWED = new Set(["online", "busy", "offline"]);

@Injectable()
export class PresenceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(actor: AuthUser) {
    const profile = await this.ensureProfile(actor.id, actor.brandId);
    return { presence: profile.presence, last_seen_at: profile.lastSeenAt, max_concurrent: profile.maxConcurrent };
  }

  async set(actor: AuthUser, presence: string) {
    if (!ALLOWED.has(presence)) throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "状态只能是 online、busy 或 offline");
    const current = await this.ensureProfile(actor.id, actor.brandId);
    if (current.presence === presence) {
      await this.prisma.agentProfile.update({
        where: { userId: actor.id },
        data: { lastSeenAt: new Date() },
      });
      return this.get(actor);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.agentProfile.update({
        where: { userId: actor.id },
        data: { presence, lastSeenAt: new Date() },
      });
      await tx.agentStatusLog.create({
        data: { userId: actor.id, fromPresence: current.presence, toPresence: presence },
      });
    });
    return this.get(actor);
  }

  /** 某日工时秒数。没有状态日志时是 0，不编造。 */
  async workSecondsForDay(userId: string, dayStart: Date, dayEnd: Date): Promise<number> {
    const logs = await this.prisma.agentStatusLog.findMany({
      where: { userId, changedAt: { lt: dayEnd } },
      orderBy: { changedAt: "asc" },
      select: { toPresence: true, changedAt: true },
    });
    const before = logs.filter((row) => row.changedAt.getTime() < dayStart.getTime());
    const initial = before.at(-1)?.toPresence ?? "offline";
    return workSecondsInWindow(
      logs.filter((row) => row.changedAt.getTime() >= dayStart.getTime()).map((row) => ({ presence: row.toPresence, changedAt: row.changedAt })),
      dayStart,
      dayEnd,
      initial,
    );
  }

  private async ensureProfile(userId: string, brandId: string) {
    const existing = await this.prisma.agentProfile.findUnique({ where: { userId } });
    if (existing) return existing;
    return this.prisma.agentProfile.create({
      data: { userId, brandId, presence: "offline" },
    });
  }
}
