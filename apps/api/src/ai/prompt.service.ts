/**
 * Prompt 版本。草稿可改，发布后成为 active，同用途旧 active 退为 retired。
 * 正文不打普通运维日志。
 */
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

export const PROMPT_PURPOSES = ["planner", "generator", "summary", "daily_report_comment"] as const;
export type PromptPurpose = (typeof PROMPT_PURPOSES)[number];

@Injectable()
export class PromptService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, purpose?: string) {
    if (purpose && !PROMPT_PURPOSES.includes(purpose as PromptPurpose)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "用途不在名单里");
    }
    const rows = await this.prisma.promptVersion.findMany({
      where: { brandId: actor.brandId, ...(purpose ? { purpose } : {}) },
      orderBy: [{ purpose: "asc" }, { versionNo: "desc" }],
      take: 100,
      select: {
        id: true,
        purpose: true,
        versionNo: true,
        status: true,
        publishedAt: true,
        createdAt: true,
        body: true,
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        purpose: row.purpose,
        version_no: row.versionNo,
        status: row.status,
        published_at: row.publishedAt,
        created_at: row.createdAt,
        body_preview: row.body.slice(0, 120),
        body: row.body,
      })),
    };
  }

  async createDraft(actor: AuthUser, input: { purpose: string; body: string }) {
    if (!PROMPT_PURPOSES.includes(input.purpose as PromptPurpose)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "用途不在名单里");
    }
    const body = input.body.trim();
    if (body.length < 8 || body.length > 20_000) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "正文长度不合适");
    }
    if (input.purpose === "daily_report_comment" && /回复顾客|发给客户/.test(body)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "日报评论 Prompt 不能用于在线回复");
    }
    const latest = await this.prisma.promptVersion.findFirst({
      where: { brandId: actor.brandId, purpose: input.purpose },
      orderBy: { versionNo: "desc" },
      select: { versionNo: true },
    });
    const created = await this.prisma.promptVersion.create({
      data: {
        brandId: actor.brandId,
        purpose: input.purpose,
        versionNo: (latest?.versionNo ?? 0) + 1,
        body,
        status: "draft",
        createdBy: actor.id,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "prompt.draft.create",
        objectType: "prompt_version",
        objectId: created.id,
        summary: { purpose: input.purpose, version_no: created.versionNo },
      },
    });
    return { id: created.id, purpose: created.purpose, version_no: created.versionNo, status: created.status };
  }

  async publish(actor: AuthUser, id: string) {
    const current = await this.prisma.promptVersion.findFirst({
      where: { id, brandId: actor.brandId },
    });
    if (!current) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "Prompt 不存在");
    if (current.status !== "draft") throw new ApiException(HttpStatus.CONFLICT, "prompt_not_draft", "只有草稿可以发布");
    await this.prisma.$transaction(async (tx) => {
      await tx.promptVersion.updateMany({
        where: { brandId: actor.brandId, purpose: current.purpose, status: "active" },
        data: { status: "retired" },
      });
      await tx.promptVersion.update({
        where: { id: current.id },
        data: { status: "active", publishedAt: new Date(), publishedBy: actor.id },
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "prompt.publish",
          objectType: "prompt_version",
          objectId: current.id,
          summary: { purpose: current.purpose, version_no: current.versionNo },
        },
      });
    });
    return { id: current.id, purpose: current.purpose, version_no: current.versionNo, status: "active" };
  }

  /** 在线回复只取 generator 的 active。没有就返回空，调用方用内置模板。 */
  async activeBody(brandId: string, purpose: PromptPurpose): Promise<string | null> {
    const row = await this.active(brandId, purpose);
    return row?.body ?? null;
  }

  async active(brandId: string, purpose: PromptPurpose): Promise<{ id: string; body: string } | null> {
    const row = await this.prisma.promptVersion.findFirst({
      where: { brandId, purpose, status: "active" },
      select: { id: true, body: true },
    });
    return row;
  }
}
