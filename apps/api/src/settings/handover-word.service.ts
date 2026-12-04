/**
 * 词表有草稿和已发布两份。建议只读已发布。
 * 发布前用固定例句挡下会把价格、时效误判成转人工的词。
 */
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { handoverPublishErrors, normalizeHandoverWords } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

@Injectable()
export class HandoverWordService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(actor: AuthUser) {
    const rows = await this.prisma.handoverWordVersion.findMany({
      where: { brandId: actor.brandId, status: { in: ["published", "draft"] } },
      orderBy: { versionNo: "desc" },
    });
    const published = rows.find((row) => row.status === "published");
    const draft = rows.find((row) => row.status === "draft");
    return {
      published: published?.words ?? [],
      draft: draft?.words ?? null,
    };
  }

  /** 只改草稿。已发布的词保持不动，建议仍用旧词。 */
  async saveDraft(actor: AuthUser, words: string[], ip?: string) {
    const next = normalizeHandoverWords(words);
    if (next.length === 0) throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "至少留下两个字的词");
    const latest = await this.prisma.handoverWordVersion.findFirst({
      where: { brandId: actor.brandId },
      orderBy: { versionNo: "desc" },
    });
    if (latest?.status === "draft") {
      await this.prisma.handoverWordVersion.update({ where: { id: latest.id }, data: { words: next } });
    } else {
      await this.prisma.handoverWordVersion.create({
        data: { brandId: actor.brandId, versionNo: (latest?.versionNo ?? 0) + 1, status: "draft", words: next },
      });
    }
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "handover_words.draft",
        objectType: "handover_word_version",
        summary: { word_count: next.length },
        ip: ip ?? null,
      },
    });
    return this.get(actor);
  }

  /** 例句不过就不能替换正在使用的词表。 */
  async publish(actor: AuthUser, ip?: string) {
    const draft = await this.prisma.handoverWordVersion.findFirst({
      where: { brandId: actor.brandId, status: "draft" },
      orderBy: { versionNo: "desc" },
    });
    if (!draft) throw new ApiException(HttpStatus.CONFLICT, "handover_no_draft", "没有待发布的草稿");
    const errors = handoverPublishErrors(draft.words);
    if (errors.length > 0) throw new ApiException(HttpStatus.CONFLICT, "handover_regression", errors.join("；"));
    await this.prisma.$transaction(async (tx) => {
      await tx.handoverWordVersion.updateMany({
        where: { brandId: actor.brandId, status: "published" },
        data: { status: "superseded" },
      });
      await tx.handoverWordVersion.update({
        where: { id: draft.id },
        data: { status: "published", publishedAt: new Date(), publishedBy: actor.id },
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "handover_words.publish",
          objectType: "handover_word_version",
          objectId: draft.id,
          summary: { word_count: draft.words.length, version_no: draft.versionNo },
          ip: ip ?? null,
        },
      });
    });
    return this.get(actor);
  }
}
