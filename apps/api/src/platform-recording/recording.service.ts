import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  RECORDING_SLOTS,
  emptySelectorPack,
  nextRecordingSlot,
  packProbeChecklist,
  requiredSlotsComplete,
  type RecordingSlotKey,
  type SelectorBinding,
  type SelectorPackDocument,
} from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";

type CapturedMap = Partial<Record<RecordingSlotKey, SelectorBinding>>;

@Injectable()
export class RecordingService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  slots() {
    return { items: RECORDING_SLOTS };
  }

  async listPlatforms(actor: AuthUser) {
    void actor;
    const rows = await this.prisma.platform.findMany({ orderBy: { code: "asc" } });
    return {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        source: row.source,
      })),
    };
  }

  async listPacks(actor: AuthUser, platformId?: string) {
    const rows = await this.prisma.platformSelectorPack.findMany({
      where: {
        brandId: actor.brandId,
        ...(platformId ? { platformId } : {}),
      },
      include: { platform: { select: { id: true, code: true, name: true, source: true } } },
      orderBy: [{ platformId: "asc" }, { versionNo: "desc" }],
    });
    return { items: rows.map((row) => this.presentPack(row)) };
  }

  async listSessions(actor: AuthUser) {
    const rows = await this.prisma.platformRecordingSession.findMany({
      where: { brandId: actor.brandId, status: { in: ["open", "capturing", "testing"] } },
      include: { platform: { select: { id: true, code: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    return { items: rows.map((row) => this.presentSession(row)) };
  }

  /** 登记可录制平台（source=recorded）。code 小写字母数字下划线。 */
  async ensurePlatform(actor: AuthUser, input: { code: string; name: string }, ip?: string) {
    const code = input.code.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(code)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_platform_code", "平台码需以字母开头，仅小写字母数字下划线");
    }
    if (code === "meituan" || code === "douyin") {
      throw new ApiException(HttpStatus.CONFLICT, "platform_builtin", "美团/抖音请用内置适配器，不要走录制覆盖");
    }
    const row = await this.prisma.platform.upsert({
      where: { code },
      create: { code, name: input.name.trim(), source: "recorded" },
      update: { name: input.name.trim(), source: "recorded" },
    });
    await this.audit(actor, "platform.ensure_recorded", row.id, { code: row.code }, ip);
    return { id: row.id, code: row.code, name: row.name, source: row.source };
  }

  async startSession(
    actor: AuthUser,
    input: { platform_id: string; worker_id?: string; url_patterns?: string[]; skip_optional?: boolean },
    ip?: string,
  ) {
    const platform = await this.prisma.platform.findUnique({ where: { id: input.platform_id } });
    if (!platform) throw new ApiException(HttpStatus.NOT_FOUND, "platform_not_found", "平台不存在");
    if (platform.code === "meituan" || platform.code === "douyin") {
      throw new ApiException(HttpStatus.CONFLICT, "platform_builtin", "内置平台不要用录制覆盖");
    }
    await this.prisma.platformRecordingSession.updateMany({
      where: { brandId: actor.brandId, status: { in: ["open", "capturing"] } },
      data: { status: "cancelled" },
    });
    const first = nextRecordingSlot({}, Boolean(input.skip_optional));
    const row = await this.prisma.platformRecordingSession.create({
      data: {
        brandId: actor.brandId,
        platformId: platform.id,
        workerId: input.worker_id ?? null,
        status: "capturing",
        currentSlot: first?.key ?? null,
        skipOptional: Boolean(input.skip_optional),
        captured: {},
        urlPatterns: input.url_patterns ?? [],
        createdBy: actor.id,
      },
      include: { platform: { select: { id: true, code: true, name: true } } },
    });
    await this.prisma.platform.update({ where: { id: platform.id }, data: { source: "recorded" } });
    await this.audit(actor, "recording.start", row.id, { platform: platform.code }, ip);
    return this.presentSession(row);
  }

  async skipSlot(actor: AuthUser, sessionId: string, ip?: string) {
    const row = await this.requireSession(actor.brandId, sessionId);
    if (row.status !== "capturing" && row.status !== "open") {
      throw new ApiException(HttpStatus.CONFLICT, "session_not_capturing", "当前会话不在采集中");
    }
    const slot = row.currentSlot as RecordingSlotKey | null;
    const meta = RECORDING_SLOTS.find((item) => item.key === slot);
    if (!meta) throw new ApiException(HttpStatus.CONFLICT, "no_current_slot", "没有可跳过的槽位");
    if (meta.required) throw new ApiException(HttpStatus.BAD_REQUEST, "slot_required", "必填槽位不能跳过");
    const captured = asCaptured(row.captured);
    const next = nextRecordingSlot(captured, true);
    const updated = await this.prisma.platformRecordingSession.update({
      where: { id: row.id },
      data: {
        currentSlot: next?.key ?? null,
        skipOptional: true,
        status: next ? "capturing" : "completed",
      },
      include: { platform: { select: { id: true, code: true, name: true } } },
    });
    if (!next) await this.materializeDraftPack(actor, updated.id, ip);
    return this.getSession(actor, updated.id);
  }

  async cancelSession(actor: AuthUser, sessionId: string, ip?: string) {
    const row = await this.requireSession(actor.brandId, sessionId);
    await this.prisma.platformRecordingSession.update({
      where: { id: row.id },
      data: { status: "cancelled", currentSlot: null },
    });
    await this.audit(actor, "recording.cancel", row.id, {}, ip);
    return { id: row.id, status: "cancelled" };
  }

  async getSession(actor: AuthUser, sessionId: string) {
    const row = await this.prisma.platformRecordingSession.findFirst({
      where: { id: sessionId, brandId: actor.brandId },
      include: { platform: { select: { id: true, code: true, name: true } } },
    });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "session_not_found", "录制会话不存在");
    return this.presentSession(row);
  }

  /** 边端上报一次点击生成的 CSS。 */
  async captureFromEdge(
    token: string,
    input: {
      session_id: string;
      slot_key: string;
      css: string;
      tag?: string;
      text_sample?: string;
      page_url?: string;
    },
  ) {
    const resolved = await this.requireWorkerByToken(token);
    const row = await this.prisma.platformRecordingSession.findFirst({
      where: {
        id: input.session_id,
        brandId: resolved.brandId,
        status: { in: ["open", "capturing"] },
      },
    });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "session_not_found", "录制会话不存在或已结束");
    if (row.workerId && row.workerId !== resolved.id) {
      throw new ApiException(HttpStatus.FORBIDDEN, "wrong_worker", "该录制会话绑定了其他边端");
    }
    if (!row.workerId) {
      await this.prisma.platformRecordingSession.update({
        where: { id: row.id },
        data: { workerId: resolved.id },
      });
    }
    return this.applyCapture(row.id, {
      slot_key: input.slot_key,
      css: input.css,
      tag: input.tag,
      text_sample: input.text_sample,
      page_url: input.page_url,
      actorUserId: null,
      brandId: resolved.brandId,
    });
  }

  async captureFromAdmin(
    actor: AuthUser,
    sessionId: string,
    input: { slot_key: string; css: string; tag?: string; text_sample?: string; page_url?: string },
    ip?: string,
  ) {
    await this.requireSession(actor.brandId, sessionId);
    const result = await this.applyCapture(sessionId, {
      ...input,
      actorUserId: actor.id,
      brandId: actor.brandId,
    });
    await this.audit(actor, "recording.capture", sessionId, { slot: input.slot_key }, ip);
    return result;
  }

  async finishToDraft(actor: AuthUser, sessionId: string, ip?: string) {
    const row = await this.requireSession(actor.brandId, sessionId);
    const captured = asCaptured(row.captured);
    if (!requiredSlotsComplete(captured)) {
      throw new ApiException(HttpStatus.CONFLICT, "slots_incomplete", "必填槽位尚未录完");
    }
    const pack = await this.materializeDraftPack(actor, row.id, ip);
    return pack;
  }

  async publishPack(actor: AuthUser, packId: string, ip?: string) {
    const pack = await this.prisma.platformSelectorPack.findFirst({
      where: { id: packId, brandId: actor.brandId },
      include: { platform: true },
    });
    if (!pack) throw new ApiException(HttpStatus.NOT_FOUND, "pack_not_found", "选择器包不存在");
    const doc = pack.document as unknown as SelectorPackDocument;
    if (!requiredSlotsComplete(doc.slots ?? {})) {
      throw new ApiException(HttpStatus.CONFLICT, "slots_incomplete", "必填槽位不完整，不能发布");
    }
    const report = pack.testReport as { ok?: boolean } | null;
    if (!report || report.ok !== true) {
      throw new ApiException(HttpStatus.CONFLICT, "probe_required", "请先完成地标试跑且结果为通过");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.platformSelectorPack.updateMany({
        where: { brandId: actor.brandId, platformId: pack.platformId, status: "published" },
        data: { status: "retired" },
      });
      await tx.platformSelectorPack.update({
        where: { id: pack.id },
        data: { status: "published", publishedAt: new Date(), publishedBy: actor.id },
      });
      await tx.platform.update({ where: { id: pack.platformId }, data: { source: "recorded" } });
    });
    await this.audit(actor, "recording.publish", pack.id, { platform: pack.platform.code, version: pack.versionNo }, ip);
    return this.listPacks(actor, pack.platformId).then((data) => data.items.find((item) => item.id === pack.id));
  }

  /** 边端心跳附带的录制指令。 */
  async directiveForWorker(brandId: string, workerId: string) {
    const row = await this.prisma.platformRecordingSession.findFirst({
      where: {
        brandId,
        status: "capturing",
        OR: [{ workerId: null }, { workerId }],
      },
      include: { platform: { select: { code: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (!row?.currentSlot) {
      const probe = await this.pendingProbe(brandId);
      return { recording: null as null, probe };
    }
    const meta = RECORDING_SLOTS.find((item) => item.key === row.currentSlot);
    return {
      recording: {
        session_id: row.id,
        platform_code: row.platform.code,
        platform_name: row.platform.name,
        slot_key: row.currentSlot,
        slot_label: meta?.label ?? row.currentSlot,
        instruction: meta?.instruction ?? "请点击目标元素",
        required: meta?.required ?? true,
        url_patterns: row.urlPatterns,
      },
      probe: null as null,
    };
  }

  async queueProbe(actor: AuthUser, packId: string, ip?: string) {
    const pack = await this.prisma.platformSelectorPack.findFirst({
      where: { id: packId, brandId: actor.brandId },
      include: { platform: true },
    });
    if (!pack) throw new ApiException(HttpStatus.NOT_FOUND, "pack_not_found", "选择器包不存在");
    await this.prisma.platformSelectorPack.update({
      where: { id: pack.id },
      data: {
        testReport: {
          status: "queued",
          queued_at: new Date().toISOString(),
          ok: false,
        } as Prisma.InputJsonValue,
      },
    });
    await this.audit(actor, "recording.probe_queue", pack.id, { platform: pack.platform.code }, ip);
    return { id: pack.id, probe_status: "queued" };
  }

  async submitProbeReport(
    token: string,
    input: {
      pack_id: string;
      ok: boolean;
      page_url?: string;
      results: { key: string; css: string; found: boolean; count?: number; error?: string }[];
    },
  ) {
    const worker = await this.requireWorkerByToken(token);
    const pack = await this.prisma.platformSelectorPack.findFirst({
      where: { id: input.pack_id, brandId: worker.brandId },
    });
    if (!pack) throw new ApiException(HttpStatus.NOT_FOUND, "pack_not_found", "选择器包不存在");
    const report = {
      status: "done",
      ok: input.ok,
      page_url: input.page_url ?? null,
      results: input.results,
      reported_at: new Date().toISOString(),
      worker_id: worker.id,
    };
    await this.prisma.platformSelectorPack.update({
      where: { id: pack.id },
      data: { testReport: report as Prisma.InputJsonValue },
    });
    return { id: pack.id, ok: input.ok };
  }

  async publishedPacksForBrand(brandId: string) {
    const rows = await this.prisma.platformSelectorPack.findMany({
      where: { brandId, status: "published" },
      include: { platform: { select: { code: true, name: true } } },
    });
    return rows.map((row) => ({
      pack_id: row.id,
      platform_code: row.platform.code,
      platform_name: row.platform.name,
      version_no: row.versionNo,
      document: row.document as unknown as SelectorPackDocument,
    }));
  }

  private async pendingProbe(brandId: string) {
    const pack = await this.prisma.platformSelectorPack.findFirst({
      where: {
        brandId,
        status: { in: ["draft", "published"] },
      },
      include: { platform: { select: { code: true, name: true } } },
      orderBy: { updatedAt: "desc" },
    });
    if (!pack) return null;
    const report = pack.testReport as { status?: string } | null;
    if (report?.status !== "queued") return null;
    const doc = pack.document as unknown as SelectorPackDocument;
    return {
      pack_id: pack.id,
      platform_code: pack.platform.code,
      url_patterns: doc.url_patterns ?? [],
      checklist: packProbeChecklist(doc),
    };
  }

  private async applyCapture(
    sessionId: string,
    input: {
      slot_key: string;
      css: string;
      tag?: string;
      text_sample?: string;
      page_url?: string;
      actorUserId: string | null;
      brandId: string;
    },
  ) {
    const row = await this.prisma.platformRecordingSession.findFirst({ where: { id: sessionId, brandId: input.brandId } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "session_not_found", "录制会话不存在");
    const slotKey = input.slot_key as RecordingSlotKey;
    if (!RECORDING_SLOTS.some((item) => item.key === slotKey)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_slot", "未知槽位");
    }
    if (row.currentSlot && row.currentSlot !== slotKey) {
      throw new ApiException(HttpStatus.CONFLICT, "slot_mismatch", `当前应采集 ${row.currentSlot}`);
    }
    const css = input.css.trim();
    if (!css || css.length > 500) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_css", "选择器无效");
    }
    if (/[;{}]|javascript:|expression\(/i.test(css)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "css_forbidden", "选择器不能包含脚本片段");
    }
    const captured = asCaptured(row.captured);
    captured[slotKey] = {
      css,
      tag: input.tag?.slice(0, 40),
      text_sample: input.text_sample?.slice(0, 80),
      recorded_url: input.page_url?.slice(0, 500),
      recorded_at: new Date().toISOString(),
    };
    const patterns = [...row.urlPatterns];
    if (input.page_url) {
      try {
        const host = new URL(input.page_url).host;
        if (host && !patterns.includes(host)) patterns.push(host);
      } catch {
        // ignore
      }
    }
    const next = nextRecordingSlot(captured, row.skipOptional);
    await this.prisma.platformRecordingSession.update({
      where: { id: row.id },
      data: {
        captured: captured as Prisma.InputJsonValue,
        currentSlot: next?.key ?? null,
        pageUrl: input.page_url ?? row.pageUrl,
        urlPatterns: patterns,
        status: next ? "capturing" : "completed",
        workerId: row.workerId,
      },
    });
    if (!next) {
      await this.materializeDraftPackForBrand(input.brandId, row.id, input.actorUserId);
    }
    const fresh = await this.prisma.platformRecordingSession.findFirst({
      where: { id: row.id },
      include: { platform: { select: { id: true, code: true, name: true } } },
    });
    return this.presentSession(fresh!);
  }

  private async materializeDraftPackForBrand(brandId: string, sessionId: string, actorUserId: string | null) {
    const actor = {
      id: actorUserId ?? "system",
      brandId,
      name: "system",
      email: "",
      permissions: [],
    } as AuthUser;
    return this.materializeDraftPack(actor, sessionId);
  }

  private async materializeDraftPack(actor: AuthUser, sessionId: string, ip?: string) {
    const row = await this.prisma.platformRecordingSession.findFirst({
      where: { id: sessionId, brandId: actor.brandId },
      include: { platform: true },
    });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "session_not_found", "录制会话不存在");
    const captured = asCaptured(row.captured);
    if (!requiredSlotsComplete(captured)) {
      throw new ApiException(HttpStatus.CONFLICT, "slots_incomplete", "必填槽位尚未录完");
    }
    const latest = await this.prisma.platformSelectorPack.findFirst({
      where: { brandId: actor.brandId, platformId: row.platformId },
      orderBy: { versionNo: "desc" },
    });
    const document: SelectorPackDocument = {
      ...emptySelectorPack(row.urlPatterns),
      slots: captured,
    };
    const pack = await this.prisma.platformSelectorPack.create({
      data: {
        brandId: actor.brandId,
        platformId: row.platformId,
        versionNo: (latest?.versionNo ?? 0) + 1,
        status: "draft",
        document: document as unknown as Prisma.InputJsonValue,
        createdBy: actor.id === "system" ? null : actor.id,
      },
      include: { platform: { select: { id: true, code: true, name: true, source: true } } },
    });
    await this.prisma.platformRecordingSession.update({
      where: { id: row.id },
      data: { status: "completed", packId: pack.id, currentSlot: null },
    });
    if (actor.id !== "system") {
      await this.audit(actor, "recording.draft_pack", pack.id, { platform: row.platform.code, version: pack.versionNo }, ip);
    }
    return this.presentPack(pack);
  }

  private async requireSession(brandId: string, id: string) {
    const row = await this.prisma.platformRecordingSession.findFirst({ where: { id, brandId } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "session_not_found", "录制会话不存在");
    return row;
  }

  private async requireWorkerByToken(token: string) {
    const { hashToken } = await import("../rpa/tokens");
    const credentialHash = hashToken(token);
    const worker = await this.prisma.rpaWorker.findFirst({
      where: { credentialHash, status: { not: "disabled" } },
    });
    if (!worker) throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "边端凭证无效");
    return worker;
  }

  private presentSession(row: {
    id: string;
    platformId: string;
    workerId: string | null;
    status: string;
    currentSlot: string | null;
    skipOptional: boolean;
    captured: unknown;
    pageUrl: string | null;
    urlPatterns: string[];
    packId: string | null;
    createdAt: Date;
    updatedAt: Date;
    platform?: { id: string; code: string; name: string };
  }) {
    const captured = asCaptured(row.captured);
    const current = RECORDING_SLOTS.find((item) => item.key === row.currentSlot) ?? null;
    return {
      id: row.id,
      platform_id: row.platformId,
      platform_code: row.platform?.code ?? null,
      platform_name: row.platform?.name ?? null,
      worker_id: row.workerId,
      status: row.status,
      current_slot: row.currentSlot,
      current_label: current?.label ?? null,
      instruction: current?.instruction ?? null,
      required: current?.required ?? null,
      skip_optional: row.skipOptional,
      captured,
      page_url: row.pageUrl,
      url_patterns: row.urlPatterns,
      pack_id: row.packId,
      progress: {
        filled: Object.keys(captured).filter((key) => captured[key as RecordingSlotKey]?.css).length,
        total: RECORDING_SLOTS.length,
        required_done: requiredSlotsComplete(captured),
      },
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private presentPack(row: {
    id: string;
    platformId: string;
    versionNo: number;
    status: string;
    document: unknown;
    testReport: unknown;
    publishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    platform?: { id: string; code: string; name: string; source?: string };
  }) {
    return {
      id: row.id,
      platform_id: row.platformId,
      platform_code: row.platform?.code ?? null,
      platform_name: row.platform?.name ?? null,
      version_no: row.versionNo,
      status: row.status,
      document: row.document,
      test_report: row.testReport,
      published_at: row.publishedAt?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private async audit(actor: AuthUser, action: string, objectId: string, summary: object, ip?: string) {
    if (actor.id === "system") return;
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: "platform_recording",
        objectId,
        summary,
        ip: ip ?? null,
      },
    });
  }
}

function asCaptured(value: unknown): CapturedMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as CapturedMap;
}

