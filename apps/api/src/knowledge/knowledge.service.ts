/**
 * 草稿可以导入。发布后才切成片段并写向量。
 * 检索只读已发布片段，避免没看过的价格被当成依据。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { embedTexts, vectorLiteral } from "../ai/openai-compat";
import { LlmConfigService, type ResolvedLlmEndpoint } from "../ai/llm-config.service";
import {
  DEFAULT_KNOWLEDGE_CATEGORY,
  KNOWLEDGE_CATEGORIES,
  parseKnowledgeCsv,
  type KnowledgeImportError,
} from "./knowledge-import";
import { mergeHybridHits, rankPublishedChunks, splitKnowledgeBody } from "./knowledge-search";

interface GoldenQuestion {
  id: string;
  question: string;
  expect_hit: boolean;
  must_include?: string[];
  forbid_categories?: string[];
  note?: string;
}

function loadGoldenQuestions(): GoldenQuestion[] {
  const candidates = [
    join(process.cwd(), "fixtures/golden-questions/sample.json"),
    join(process.cwd(), "../../fixtures/golden-questions/sample.json"),
  ];
  const path = candidates.find((item) => existsSync(item));
  if (!path) return [];
  return JSON.parse(readFileSync(path, "utf8")) as GoldenQuestion[];
}

@Injectable()
export class KnowledgeService {
  private readonly log = new Logger(KnowledgeService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LlmConfigService) private readonly llm: LlmConfigService,
  ) {}

  async list(actor: AuthUser) {
    const rows = await this.prisma.knowledgeDocument.findMany({
      where: { brandId: actor.brandId, status: { not: "deleted" } },
      include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" },
    });
    return {
      items: rows.map((row) => {
        const version = row.versions[0];
        return {
          id: row.id,
          title: row.title,
          category: row.category,
          document_status: row.status,
          version_status: version?.status ?? "draft",
          published_at: version?.publishedAt ?? null,
        };
      }),
    };
  }

  async getDocument(actor: AuthUser, documentId: string) {
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, brandId: actor.brandId, status: { not: "deleted" } },
      include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
    });
    const version = document?.versions[0];
    if (!document || !version) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "知识不存在");
    return {
      id: document.id,
      title: document.title,
      category: document.category,
      document_status: document.status,
      version_status: version.status,
      version_no: version.versionNo,
      body: version.bodyText,
      published_at: version.publishedAt,
      valid_from: version.validFrom,
      valid_to: version.validTo,
    };
  }

  /** 只改当前草稿。已发布正文不能直接改，要先下线再编辑。 */
  async updateDraft(
    actor: AuthUser,
    documentId: string,
    input: { title: string; category?: string; body: string },
    ip?: string,
  ) {
    const category = normalizeKnowledgeCategory(input.category);
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, brandId: actor.brandId, status: { not: "deleted" } },
      include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
    });
    const version = document?.versions[0];
    if (!document || !version) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "知识不存在");
    if (version.status !== "draft") {
      throw new ApiException(HttpStatus.CONFLICT, "knowledge_not_draft", "只有草稿可以编辑，已发布的请先下线");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeDocument.update({
        where: { id: document.id },
        data: { title: input.title, category },
      });
      await tx.knowledgeDocumentVersion.update({
        where: { id: version.id },
        data: { bodyText: input.body },
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "knowledge.draft.update",
          objectType: "knowledge_document",
          objectId: document.id,
          summary: { title: input.title, category },
          ip: ip ?? null,
        },
      });
    });
    return this.getDocument(actor, documentId);
  }

  /**
   * 下线已发布知识：片段立刻不可检索，当前版本标成 superseded，
   * 并另开一版草稿方便改完再发。不删历史片段。
   */
  async unpublish(actor: AuthUser, documentId: string, ip?: string) {
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, brandId: actor.brandId, status: { not: "deleted" } },
      include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
    });
    const version = document?.versions[0];
    if (!document || !version) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "知识不存在");
    if (version.status !== "published") {
      throw new ApiException(HttpStatus.CONFLICT, "knowledge_not_published", "只有已发布的知识可以下线");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeChunk.updateMany({
        where: { versionId: version.id, searchable: true },
        data: { searchable: false },
      });
      await tx.knowledgeDocumentVersion.update({
        where: { id: version.id },
        data: { status: "superseded" },
      });
      await tx.knowledgeDocumentVersion.create({
        data: {
          documentId: document.id,
          versionNo: version.versionNo + 1,
          status: "draft",
          bodyText: version.bodyText,
        },
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "knowledge.unpublish",
          objectType: "knowledge_document",
          objectId: document.id,
          summary: { title: document.title, from_version: version.versionNo },
          ip: ip ?? null,
        },
      });
    });
    return this.getDocument(actor, documentId);
  }

  /** 单篇草稿。正文原样保存，发布前不参与检索。类别可空，默认未分类。 */
  async createDocument(
    actor: AuthUser,
    input: { title: string; category?: string; body: string; source_filename?: string },
    ip?: string,
  ) {
    const category = normalizeKnowledgeCategory(input.category);
    const document = await this.prisma.knowledgeDocument.create({
      data: {
        brandId: actor.brandId,
        category,
        title: input.title,
        status: "uploaded",
        createdBy: actor.id,
        versions: {
          create: { versionNo: 1, status: "draft", bodyText: input.body },
        },
      },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "knowledge.draft.create",
        objectType: "knowledge_document",
        objectId: document.id,
        summary: {
          title: input.title,
          category,
          source_filename: input.source_filename ?? null,
        },
        ip: ip ?? null,
      },
    });
    return {
      id: document.id,
      title: document.title,
      category: document.category,
      version_status: "draft",
    };
  }

  /** 每一篇成功的都写成草稿版本。失败行不写入，也不因此丢掉其余篇。 */
  async importDocuments(actor: AuthUser, csv: string, ip?: string) {
    const parsed = parseKnowledgeCsv(csv);
    const created: { row: number; title: string }[] = [];
    const errors: KnowledgeImportError[] = [...parsed.errors];
    for (const item of parsed.rows) {
      const document = await this.prisma.knowledgeDocument.create({
        data: {
          brandId: actor.brandId,
          category: item.category,
          title: item.title,
          status: "uploaded",
          createdBy: actor.id,
          versions: {
            create: { versionNo: 1, status: "draft", bodyText: item.body },
          },
        },
      });
      await this.prisma.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "knowledge.draft.create",
          objectType: "knowledge_document",
          objectId: document.id,
          summary: { title: item.title, category: item.category },
          ip: ip ?? null,
        },
      });
      created.push({ row: item.row, title: item.title });
    }
    errors.sort((left, right) => left.row - right.row);
    return { created, errors };
  }

  /**
   * 发布当前草稿。同一文档上一次已发布的版本改为已替换，它的片段不再可搜。
   * 知识管理员不能发布自己写的稿。超级管理员有用户管理权限，可以代发。
   */
  async publish(
    actor: AuthUser,
    documentId: string,
    ip?: string,
    validity?: { valid_from?: string | null; valid_to?: string | null },
  ) {
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, brandId: actor.brandId, status: { not: "deleted" } },
      include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
    });
    const version = document?.versions[0];
    if (!document || !version) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "知识不存在");
    if (version.status !== "draft") throw new ApiException(HttpStatus.CONFLICT, "knowledge_not_draft", "当前版本不是草稿");
    if (document.createdBy === actor.id && !actor.permissions.includes("user.write")) {
      throw new ApiException(HttpStatus.FORBIDDEN, "knowledge_self_publish", "不能发布自己写的草稿");
    }
    const pieces = splitKnowledgeBody(version.bodyText);
    if (pieces.length === 0) throw new ApiException(HttpStatus.CONFLICT, "knowledge_empty", "正文是空的，不能发布");
    const validFrom = parseOptionalDate(validity?.valid_from);
    const validTo = parseOptionalDate(validity?.valid_to);
    if (validFrom && validTo && validTo.getTime() <= validFrom.getTime()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "有效期结束必须晚于开始");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeChunk.updateMany({
        where: { version: { documentId, status: "published" } },
        data: { searchable: false },
      });
      await tx.knowledgeDocumentVersion.updateMany({
        where: { documentId, status: "published" },
        data: { status: "superseded" },
      });
      await tx.knowledgeDocumentVersion.update({
        where: { id: version.id },
        data: {
          status: "published",
          publishedAt: new Date(),
          publishedBy: actor.id,
          validFrom,
          validTo,
        },
      });
      await tx.knowledgeChunk.createMany({
        data: pieces.map((body, seq) => ({ versionId: version.id, seq, bodyText: body, searchable: true })),
      });
      await tx.auditLog.create({
        data: {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: "knowledge.publish",
          objectType: "knowledge_document",
          objectId: document.id,
          summary: { title: document.title, category: document.category, chunks: pieces.length },
          ip: ip ?? null,
        },
      });
    });
    const chunks = await this.prisma.knowledgeChunk.findMany({
      where: { versionId: version.id, searchable: true },
      orderBy: { seq: "asc" },
      select: { id: true, bodyText: true },
    });
    const embedding = await this.llm.resolve(actor.brandId, "embedding");
    const embedded = await this.embedChunks(chunks, embedding);
    return { id: document.id, version_status: "published", chunks: pieces.length, embedded };
  }

  /** 只在已发布且仍可检索的片段里找。有向量时做混合检索，没有就退回字面匹配。 */
  async search(actor: AuthUser, query: string, note?: { conversationId?: string }) {
    const q = query.trim();
    const embedding = await this.llm.resolve(actor.brandId, "embedding");
    if (embedding.configured) {
      await this.backfillEmbeddings(actor.brandId, embedding).catch((error) => {
        this.log.warn(`补写向量跳过：${error instanceof Error ? error.message : "unknown"}`);
      });
    }
    const now = new Date();
    const rows = await this.prisma.knowledgeChunk.findMany({
      where: {
        searchable: true,
        version: {
          status: "published",
          document: { brandId: actor.brandId, status: { not: "deleted" } },
          AND: [
            { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
            { OR: [{ validTo: null }, { validTo: { gt: now } }] },
          ],
        },
      },
      take: 200,
      select: { id: true, bodyText: true },
    });
    const lexical = rankPublishedChunks(
      q,
      rows.map((row) => ({ id: row.id, body: row.bodyText })),
    );
    let vector: { id: string; body: string; score: number }[] = [];
    if (q && embedding.configured) {
      try {
        vector = await this.vectorSearch(actor.brandId, q, embedding);
      } catch (error) {
        this.log.warn(`向量检索失败，退回字面匹配：${error instanceof Error ? error.message : "unknown"}`);
      }
    }
    const hits = embedding.configured ? mergeHybridHits({ lexical, vector }) : lexical;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const topScore = hits[0]?.score ?? null;
    await this.prisma.knowledgeQueryLog.create({
      data: {
        brandId: actor.brandId,
        conversationId: note?.conversationId ?? null,
        queryText: q.slice(0, 200),
        hit: hits.length > 0,
        topScore,
        chunkIds: hits.map((hit) => hit.id),
        scoreDetail: {
          lexical_count: lexical.length,
          vector_count: vector.length,
          hybrid: embedding.configured,
          result_count: hits.length,
        },
      },
    });
    await this.prisma.businessEvent.create({
      data: {
        eventName: "knowledge.search.completed",
        occurredAt: new Date(),
        statDate: new Date(`${day}T00:00:00.000Z`),
        brandId: actor.brandId,
        conversationId: note?.conversationId ?? null,
        agentUserId: actor.id,
        payload: {
          hit: hits.length > 0,
          query: q.slice(0, 40),
          result_count: hits.length,
          lexical_count: lexical.length,
          vector_count: vector.length,
          hybrid: embedding.configured,
        },
      },
    });
    return { items: hits.map((hit) => ({ chunk_id: hit.id, body: hit.body, score: Number(hit.score.toFixed(2)) })) };
  }

  /**
   * 某一上海日历日的未命中聚类。
   * 按问句原文分组，次数多的在前。不编造聚类标签。
   */
  async misses(actor: AuthUser, date: string) {
    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const rows = await this.prisma.knowledgeQueryLog.findMany({
      where: {
        brandId: actor.brandId,
        hit: false,
        createdAt: { gte: dayStart, lt: dayEnd },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { queryText: true, createdAt: true },
    });
    const groups = new Map<string, { query: string; count: number; last_at: Date }>();
    for (const row of rows) {
      const key = row.queryText.trim() || "(空问句)";
      const current = groups.get(key);
      if (!current) groups.set(key, { query: key, count: 1, last_at: row.createdAt });
      else {
        current.count += 1;
        if (row.createdAt > current.last_at) current.last_at = row.createdAt;
      }
    }
    return {
      date,
      items: [...groups.values()]
        .sort((a, b) => b.count - a.count || b.last_at.getTime() - a.last_at.getTime())
        .map((item) => ({ query: item.query, count: item.count, last_at: item.last_at })),
    };
  }

  /**
   * 跑仓库里的样例黄金题。真实 30 条业务题要业务方补 fixtures，这里不编造。
   * 只检查检索命中与片段是否含必有词，不调用发送。
   */
  async runGolden(actor: AuthUser) {
    const questions = loadGoldenQuestions();
    const results: Array<{
      id: string;
      question: string;
      expect_hit: boolean;
      hit: boolean;
      passed: boolean;
      top_score: number | null;
      detail: string;
    }> = [];
    for (const item of questions) {
      const searched = await this.search(actor, item.question);
      const hit = searched.items.length > 0;
      const top = searched.items[0] ?? null;
      const body = top?.body ?? "";
      const missing = (item.must_include ?? []).filter((word) => !body.includes(word));
      let passed = hit === item.expect_hit && missing.length === 0;
      let detail = hit ? `命中 ${searched.items.length} 条` : "未命中";
      if (item.expect_hit && missing.length > 0) {
        passed = false;
        detail = `缺关键词：${missing.join("、")}`;
      }
      if (!item.expect_hit && hit) {
        passed = false;
        detail = "预期不命中却命中了";
      }
      results.push({
        id: item.id,
        question: item.question,
        expect_hit: item.expect_hit,
        hit,
        passed,
        top_score: top ? top.score : null,
        detail,
      });
    }
    const passed = results.filter((row) => row.passed).length;
    return {
      source: "fixtures/golden-questions/sample.json",
      total: results.length,
      passed,
      failed: results.length - passed,
      items: results,
      note: "样例集不是验收用的 30 条真实业务题。补真实题前不要据此打开自动发送。",
    };
  }

  /** 给已发布但还没向量的片段补写。发布当时失败或旧数据可用。 */
  async backfillEmbeddings(brandId: string, endpoint?: ResolvedLlmEndpoint): Promise<number> {
    const embedding = endpoint ?? (await this.llm.resolve(brandId, "embedding"));
    const rows = await this.prisma.$queryRaw<Array<{ id: string; body_text: string }>>`
      SELECT kc.id, kc.body_text
      FROM knowledge_chunks kc
      INNER JOIN knowledge_document_versions v ON v.id = kc.version_id
      INNER JOIN knowledge_documents d ON d.id = v.document_id
      WHERE kc.searchable = true
        AND kc.embedding IS NULL
        AND v.status = 'published'
        AND d.brand_id = ${brandId}::uuid
        AND d.status <> 'deleted'
      ORDER BY kc.seq ASC
      LIMIT 100
    `;
    return this.embedChunks(
      rows.map((row) => ({ id: row.id, bodyText: row.body_text })),
      embedding,
    );
  }

  private async embedChunks(
    chunks: { id: string; bodyText: string }[],
    endpoint: ResolvedLlmEndpoint,
  ): Promise<number> {
    if (!endpoint.configured || !endpoint.apiKey || !endpoint.baseUrl || !endpoint.model || chunks.length === 0) {
      return 0;
    }
    const model = endpoint.model;
    let done = 0;
    for (let offset = 0; offset < chunks.length; offset += 10) {
      const batch = chunks.slice(offset, offset + 10);
      try {
        const vectors = await embedTexts({
          baseUrl: endpoint.baseUrl,
          apiKey: endpoint.apiKey,
          model,
          texts: batch.map((item) => item.bodyText.slice(0, 6000)),
          dimensions: endpoint.dimensions,
        });
        for (let index = 0; index < batch.length; index += 1) {
          const chunk = batch[index]!;
          const vector = vectors[index]!;
          await this.prisma.$executeRawUnsafe(
            `UPDATE knowledge_chunks SET embedding = $1::vector, embedding_model = $2 WHERE id = $3::uuid`,
            vectorLiteral(vector),
            model,
            chunk.id,
          );
          done += 1;
        }
      } catch (error) {
        this.log.warn(`写向量失败：${error instanceof Error ? error.message : "unknown"}`);
        break;
      }
    }
    return done;
  }

  private async vectorSearch(
    brandId: string,
    query: string,
    endpoint: ResolvedLlmEndpoint,
  ): Promise<{ id: string; body: string; score: number }[]> {
    if (!endpoint.configured || !endpoint.apiKey || !endpoint.baseUrl || !endpoint.model) return [];
    const [queryVector] = await embedTexts({
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model: endpoint.model,
      texts: [query.slice(0, 2000)],
      dimensions: endpoint.dimensions,
    });
    const literal = vectorLiteral(queryVector!);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; body_text: string; score: number }>>(
      `SELECT kc.id, kc.body_text, (1 - (kc.embedding <=> $1::vector))::float8 AS score
       FROM knowledge_chunks kc
       INNER JOIN knowledge_document_versions v ON v.id = kc.version_id
       INNER JOIN knowledge_documents d ON d.id = v.document_id
       WHERE kc.searchable = true
         AND kc.embedding IS NOT NULL
         AND v.status = 'published'
         AND d.brand_id = $2::uuid
         AND d.status <> 'deleted'
         AND (v.valid_from IS NULL OR v.valid_from <= NOW())
         AND (v.valid_to IS NULL OR v.valid_to > NOW())
       ORDER BY kc.embedding <=> $1::vector
       LIMIT 8`,
      literal,
      brandId,
    );
    return rows
      .filter((row) => row.score >= 0.35)
      .map((row) => ({ id: row.id, body: row.body_text, score: row.score }));
  }
}

export { loadGoldenQuestions };

function parseOptionalDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "有效期时间格式不对");
  }
  return parsed;
}

/** 空类别按未分类；名单外拒绝，避免乱写污染列表。 */
function normalizeKnowledgeCategory(raw: string | undefined | null): (typeof KNOWLEDGE_CATEGORIES)[number] {
  const value = (raw ?? "").trim() || DEFAULT_KNOWLEDGE_CATEGORY;
  if (!KNOWLEDGE_CATEGORIES.includes(value as (typeof KNOWLEDGE_CATEGORIES)[number])) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", `类别必须是：${KNOWLEDGE_CATEGORIES.join("、")}`);
  }
  return value as (typeof KNOWLEDGE_CATEGORIES)[number];
}
