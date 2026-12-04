import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";

/** 允许通过管理端改的业务开关。密钥永远不进这里。 */
const ALLOWED: Record<string, unknown> = {
  "rpa.poll_interval_ms": 5000,
  "takeover.claim_timeout_minutes": 3,
  "knowledge.retrieve_top_k": 5,
  "work.hours": { start: "09:00", end: "21:00", timezone: "Asia/Shanghai" },
  "retention.days": 180,
  "shadow.accuracy_gate": 0.9,
};

@Injectable()
export class ConfigService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(actor: AuthUser) {
    const rows = await this.prisma.systemConfig.findMany({ where: { brandId: actor.brandId } });
    const byKey = new Map(rows.map((row) => [row.key, row]));
    return {
      items: Object.keys(ALLOWED).map((key) => {
        const row = byKey.get(key);
        return {
          key,
          value: row?.value ?? ALLOWED[key],
          source: row ? "database" : "default",
          updated_at: row?.updatedAt ?? null,
          updated_by: row?.updatedBy ?? null,
        };
      }),
    };
  }

  async put(actor: AuthUser, key: string, value: unknown) {
    if (!(key in ALLOWED)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "config_key_forbidden", "这个配置键不允许写入，或密钥类配置只能走环境变量");
    }
    if (key.includes("secret") || key.includes("password") || key.includes("api_key") || key.includes("webhook")) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "config_key_forbidden", "密钥不能写入 system_configs");
    }
    const row = await this.prisma.systemConfig.upsert({
      where: { brandId_key: { brandId: actor.brandId, key } },
      create: { brandId: actor.brandId, key, value: value as object, updatedBy: actor.id },
      update: { value: value as object, updatedBy: actor.id },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "config.update",
        objectType: "system_config",
        objectId: row.id,
        summary: { key },
        ip: null,
      },
    });
    return { key: row.key, value: row.value, source: "database", updated_at: row.updatedAt, updated_by: row.updatedBy };
  }
}
