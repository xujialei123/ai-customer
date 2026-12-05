import { Inject, Injectable } from "@nestjs/common";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis.service";
import { checkDiskSpace } from "../health/disk";
import { LlmConfigService } from "../ai/llm-config.service";
import { ReplyPolicyService } from "../settings/reply-policy.service";

@Injectable()
export class MonitorService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(LlmConfigService) private readonly llm: LlmConfigService,
    @Inject(ReplyPolicyService) private readonly replyPolicy: ReplyPolicyService,
  ) {}

  async overview(actor: AuthUser) {
    const [database, redis, disk, openIncidents, waitingTakeovers, pendingRpa, workers, chat, embedding, autoSend] =
      await Promise.all([
      this.prisma.ping(),
      this.redis.ping(),
      checkDiskSpace(process.cwd()),
      this.prisma.incident.count({ where: { brandId: actor.brandId, status: { in: ["open", "acknowledged"] } } }),
      this.prisma.takeoverTask.count({
        where: { status: "waiting", conversation: { brandId: actor.brandId } },
      }),
      this.prisma.rpaTask.count({
        where: { status: { in: ["pending", "leased"] }, account: { brandId: actor.brandId } },
      }),
      this.prisma.rpaWorker.findMany({
        where: { brandId: actor.brandId },
        select: { code: true, status: true, lastHeartbeatAt: true, role: true },
      }),
      this.llm.resolve(actor.brandId, "generator"),
      this.llm.resolve(actor.brandId, "embedding"),
      this.replyPolicy.isAutoSendEnabled(actor.brandId),
    ]);
    const llm = {
      chat_configured: chat.configured,
      embedding_configured: embedding.configured,
      auto_send_enabled: autoSend,
    };

    const diskLevel =
      disk.usedRatio === null ? "unknown" : disk.usedRatio >= 0.8 ? "critical" : disk.usedRatio >= 0.7 ? "warn" : "ok";
    const degraded = database === "down" || redis === "down" || diskLevel === "critical";
    return {
      status: degraded ? "degraded" : "ok",
      checked_at: new Date().toISOString(),
      dependencies: {
        api: "ok",
        database,
        redis,
        disk: {
          level: diskLevel,
          free_bytes: disk.freeBytes,
          total_bytes: disk.totalBytes,
          used_ratio: disk.usedRatio,
          path: disk.path,
        },
        llm,
      },
      queues: {
        waiting_takeovers: waitingTakeovers,
        pending_rpa_tasks: pendingRpa,
        open_incidents: openIncidents,
        ai_outbound_send: autoSend ? "whitelist_only" : "disabled",
      },
      workers: workers.map((row) => ({
        code: row.code,
        role: row.role,
        status: row.status,
        last_heartbeat_at: row.lastHeartbeatAt,
      })),
    };
  }
}
