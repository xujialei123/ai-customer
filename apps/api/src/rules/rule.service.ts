/**
 * 规则草稿和发布。运行时只读已发布版本，缓存在进程内。
 * 发布后发 Redis，其他进程丢掉缓存再读库。
 */
import { HttpStatus, Inject, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  RULES_REFRESH_CHANNEL,
  applyRules,
  defaultRuleDocument,
  rulePublishErrors,
  type RuleDefinition,
  type RuleHit,
} from "@aic/contracts";
import { Prisma } from "@prisma/client";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis.service";
import type { AuthUser } from "../common/request-context";

function asJsonDocument(document: { rules: RuleDefinition[] }): Prisma.InputJsonValue {
  return document as unknown as Prisma.InputJsonValue;
}

@Injectable()
export class RuleService implements OnModuleInit, OnModuleDestroy {
  private readonly cache = new Map<string, RuleDefinition[]>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  async onModuleInit() {
    await this.redis.subscribe(RULES_REFRESH_CHANNEL, (message) => {
      this.cache.delete(message);
    });
  }

  async onModuleDestroy() {
    await this.redis.unsubscribe(RULES_REFRESH_CHANNEL);
  }

  async get(actor: AuthUser) {
    await this.ensureSeed(actor.brandId);
    const rows = await this.prisma.ruleSet.findMany({
      where: { brandId: actor.brandId, name: "default", status: { in: ["published", "draft"] } },
      orderBy: { versionNo: "desc" },
    });
    const published = rows.find((row) => row.status === "published");
    const draft = rows.find((row) => row.status === "draft");
    return {
      published: published ? { version_no: published.versionNo, document: published.document, published_at: published.publishedAt } : null,
      draft: draft ? { version_no: draft.versionNo, document: draft.document } : null,
    };
  }

  async saveDraft(actor: AuthUser, document: unknown, ip?: string) {
    const next = normalizeDocument(document);
    const latest = await this.prisma.ruleSet.findFirst({
      where: { brandId: actor.brandId, name: "default" },
      orderBy: { versionNo: "desc" },
    });
    if (latest?.status === "draft") {
      await this.prisma.ruleSet.update({ where: { id: latest.id }, data: { document: asJsonDocument(next) } });
    } else {
      await this.prisma.ruleSet.create({
        data: {
          brandId: actor.brandId,
          name: "default",
          versionNo: (latest?.versionNo ?? 0) + 1,
          status: "draft",
          document: asJsonDocument(next),
          createdBy: actor.id,
        },
      });
    }
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "rules.draft",
        objectType: "rule_set",
        summary: { rule_count: next.rules.length },
        ip: ip ?? null,
      },
    });
    return this.get(actor);
  }

  async publish(actor: AuthUser, ip?: string) {
    const draft = await this.prisma.ruleSet.findFirst({
      where: { brandId: actor.brandId, name: "default", status: "draft" },
      orderBy: { versionNo: "desc" },
    });
    if (!draft) throw new ApiException(HttpStatus.CONFLICT, "rule_no_draft", "没有待发布的草稿");
    const document = normalizeDocument(draft.document);
    const errors = rulePublishErrors(document);
    if (errors.length > 0) throw new ApiException(HttpStatus.CONFLICT, "rule_regression", errors.join("；"));
    await this.prisma.$transaction(async (tx) => {
      await tx.ruleSet.updateMany({
        where: { brandId: actor.brandId, name: "default", status: "published" },
        data: { status: "superseded" },
      });
      await tx.ruleSet.update({
        where: { id: draft.id },
        data: { status: "published", publishedAt: new Date(), publishedBy: actor.id, document: asJsonDocument(document) },
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "rules.publish",
          objectType: "rule_set",
          objectId: draft.id,
          summary: { version_no: draft.versionNo, rule_count: document.rules.length },
          ip: ip ?? null,
        },
      });
    });
    this.cache.delete(actor.brandId);
    await this.redis.publish(RULES_REFRESH_CHANNEL, actor.brandId);
    return this.get(actor);
  }

  /** 建议和入站共用。只读已发布，草稿不算。 */
  async evaluate(
    brandId: string,
    context: { text: string; messageType: string; platform: string; customerStatus: string; accountStatus: string },
  ): Promise<RuleHit[]> {
    const rules = await this.publishedRules(brandId);
    return applyRules(rules, context);
  }

  private async publishedRules(brandId: string): Promise<RuleDefinition[]> {
    const cached = this.cache.get(brandId);
    if (cached) return cached;
    await this.ensureSeed(brandId);
    const row = await this.prisma.ruleSet.findFirst({
      where: { brandId, name: "default", status: "published" },
      orderBy: { versionNo: "desc" },
    });
    const rules = normalizeDocument(row?.document ?? defaultRuleDocument()).rules;
    this.cache.set(brandId, rules);
    return rules;
  }

  private async ensureSeed(brandId: string) {
    const existing = await this.prisma.ruleSet.findFirst({ where: { brandId, name: "default" } });
    if (existing) return;
    await this.prisma.ruleSet.create({
      data: {
        brandId,
        name: "default",
        versionNo: 1,
        status: "published",
        document: asJsonDocument(defaultRuleDocument()),
        publishedAt: new Date(),
      },
    });
  }
}

function normalizeDocument(raw: unknown): { rules: RuleDefinition[] } {
  const document = raw && typeof raw === "object" ? (raw as { rules?: unknown }) : {};
  const rules = Array.isArray(document.rules) ? document.rules : [];
  return {
    rules: rules.filter((item): item is RuleDefinition => {
      if (!item || typeof item !== "object") return false;
      const row = item as RuleDefinition;
      return typeof row.id === "string" && typeof row.priority === "number" && Array.isArray(row.then);
    }),
  };
}
