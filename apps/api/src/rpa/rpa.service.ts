import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { sign, verify } from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import { contractAcceptsSend, workerLiveness } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { AppEnv } from "../config/env";
import { acceptIngressBatch, type IngressItem } from "../message/ingress";
import { MessageService } from "../message/message.service";
import { ReplyPolicyService } from "../settings/reply-policy.service";
import { WecomSettingsService } from "../settings/wecom-settings.service";
import { applyAck, applyClaim, ClaimRejected } from "./claim";
import { openSendUnknownIncident, recordPlatformFaults, scanWorkerIncidents } from "../incident/scan";
import { RecordingService } from "../platform-recording/recording.service";
import { renewAccountLease } from "./lease";
import { hashToken, newToken } from "./tokens";

const CLAIM_LEASE_MS = 20_000;
/** 下载票有效期：够点开一次浏览器下载即可。 */
const EDGE_DOWNLOAD_TICKET_SECONDS = 180;

interface HeartbeatInput {
  contractVersion: string;
  edgeVersion: string;
  hostname: string;
  chromeConnected: boolean;
  playwrightAttached: boolean;
  selectorPackVersion: string;
  platforms: { meituan: string; douyin: string };
  detectedPlatforms: string[];
  unknownTabHosts: string[];
  patrolFocus: string;
  patrolReason: string;
  accountIds: string[];
}

@Injectable()
export class RpaService {
  private readonly log = new Logger(RpaService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MessageService) private readonly messages: MessageService,
    @Inject(RecordingService) private readonly recording: RecordingService,
    @Inject(ReplyPolicyService) private readonly replyPolicy: ReplyPolicyService,
    @Inject(WecomSettingsService) private readonly wecom: WecomSettingsService,
    @Inject(AppEnv) private readonly env: AppEnv,
  ) {}

  /** 管理端自动发送开闸（白名单或全部客户）。 */
  private autoSendForBrand(brandId: string): Promise<boolean> {
    return this.replyPolicy.isAutoSendEnabled(brandId);
  }

  /**
   * 边端便携 zip 绝对路径。
   * 优先 EDGE_RUNTIME_ZIP；否则仓库/部署根下 artifacts/edge-runtime-win.zip。
   */
  resolveEdgeRuntimeZipPath(): string {
    return this.resolveArtifactPath(this.env.edgeRuntimeZip, "edge-runtime-win.zip");
  }

  /** 边端 Windows 安装包。优先 EDGE_INSTALLER_EXE；否则 artifacts/AIC-Edge-Setup-x64.exe。 */
  resolveEdgeInstallerExePath(): string {
    return this.resolveArtifactPath(this.env.edgeInstallerExe, "AIC-Edge-Setup-x64.exe");
  }

  requireEdgeRuntimeZipPath(): string {
    const path = this.resolveEdgeRuntimeZipPath();
    if (!existsSync(path)) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        "edge_kit_missing",
        "边端 ZIP 脚本包缺失。请确认仓库含 artifacts/edge-runtime-win.zip（Windows 上 pnpm edge:pack 后提交），或配置 EDGE_RUNTIME_ZIP。",
      );
    }
    return path;
  }

  requireEdgeInstallerExePath(): string {
    const path = this.resolveEdgeInstallerExePath();
    if (!existsSync(path)) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        "edge_installer_missing",
        "边端 Windows 安装包缺失。请在 Windows 执行 pnpm edge:pack:installer 并提交 artifacts/AIC-Edge-Setup-x64.exe，或配置 EDGE_INSTALLER_EXE。",
      );
    }
    return path;
  }

  /** 管理端展示两种包是否可下载。 */
  edgeKitAvailability() {
    return {
      zip: existsSync(this.resolveEdgeRuntimeZipPath()),
      installer: existsSync(this.resolveEdgeInstallerExePath()),
    };
  }

  /**
   * 签发短效下载票，管理端拿到 URL 后交给浏览器原生下载。
   * 38 MB 的安装包走 fetch+blob 会在中途被浏览器掐断（net::ERR_FAILED），不能再用内存下载。
   */
  issueEdgeDownloadTicket(user: AuthUser, kind: "zip" | "installer"): { url: string; file_name: string } {
    if (!this.env.jwtSecret) {
      throw new ApiException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        "edge_ticket_unavailable",
        "服务端缺少 JWT 密钥，无法签发下载票",
      );
    }
    const fileName = kind === "zip" ? "aic-edge-win.zip" : "AIC-Edge-Setup-x64.exe";
    const ticket = sign({ scope: "edge-download", kind, brand: user.brandId }, this.env.jwtSecret, {
      expiresIn: EDGE_DOWNLOAD_TICKET_SECONDS,
    });
    return {
      url: `/api/v1/rpa/edge-kit/download?ticket=${encodeURIComponent(ticket)}`,
      file_name: fileName,
    };
  }

  /** 凭票取安装包，只认自家签发的 edge-download 票。 */
  resolveEdgeDownloadTicket(ticket: string): { path: string; contentType: string; fileName: string } {
    let payload: { scope?: string; kind?: string } = {};
    try {
      payload = verify(ticket || "", this.env.jwtSecret ?? "") as typeof payload;
    } catch {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        "edge_ticket_invalid",
        "下载票无效或已过期，请回管理端重新点下载",
      );
    }
    if (payload.scope !== "edge-download") {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "edge_ticket_invalid", "下载票无效或已过期，请回管理端重新点下载");
    }
    if (payload.kind === "zip") {
      return { path: this.requireEdgeRuntimeZipPath(), contentType: "application/zip", fileName: "aic-edge-win.zip" };
    }
    if (payload.kind === "installer") {
      return {
        path: this.requireEdgeInstallerExePath(),
        contentType: "application/octet-stream",
        fileName: "AIC-Edge-Setup-x64.exe",
      };
    }
    throw new ApiException(HttpStatus.BAD_REQUEST, "edge_ticket_invalid", "下载票类型未知，请回管理端重新点下载");
  }

  private resolveArtifactPath(configured: string | undefined, fileName: string): string {
    const trimmed = configured?.trim();
    if (trimmed) return isAbsolute(trimmed) ? trimmed : join(process.cwd(), trimmed);
    let dir = process.cwd();
    for (let i = 0; i < 6; i += 1) {
      const candidate = join(dir, "artifacts", fileName);
      if (existsSync(candidate)) return candidate;
      const parent = join(dir, "..");
      if (parent === dir) break;
      dir = parent;
    }
    return join(process.cwd(), "artifacts", fileName);
  }

  async list(actor: AuthUser) {
    const now = new Date();
    const rows = await this.prisma.rpaWorker.findMany({
      where: { brandId: actor.brandId },
      orderBy: { code: "asc" },
    });
    for (const row of rows) {
      const live = workerLiveness(row.status, row.lastHeartbeatAt, now);
      if (row.status === "online" && live === "offline") {
        await this.prisma.rpaWorker.update({ where: { id: row.id }, data: { status: "offline" } });
        row.status = "offline";
      }
    }
    // 边端页打开时顺手扫离线。停用的和从没心跳的不开单。
    await scanWorkerIncidents(this.prisma, {
      brandId: actor.brandId,
      webhookUrl: await this.wecom.resolveForBrand(actor.brandId),
      now,
    });
    return { items: rows.map((row) => toWorker(row, now)) };
  }

  /** 令牌只返回这一次。冷备保持停用，避免两台电脑同时拿到凭证。 */
  async issueEnrollment(actor: AuthUser, workerId: string, ip?: string) {
    const worker = await this.ownWorker(actor.brandId, workerId);
    if (worker.role !== "active" || worker.status === "disabled") {
      throw new ApiException(HttpStatus.CONFLICT, "standby_disabled", "冷备保持停用。换机前先关掉正在使用的边端和 Chrome");
    }
    const token = newToken();
    await this.prisma.rpaWorker.update({
      where: { id: worker.id },
      data: { enrollmentTokenHash: hashToken(token) },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "rpa.enrollment",
        objectType: "rpa_worker",
        objectId: worker.id,
        summary: { name: worker.name },
        ip: ip ?? null,
      },
    });
    return { registration_token: token, worker_id: worker.id };
  }

  async register(registrationToken: string) {
    const worker = await this.prisma.rpaWorker.findFirst({
      where: { enrollmentTokenHash: hashToken(registrationToken) },
    });
    if (!worker || worker.status === "disabled") {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "enrollment_invalid", "注册令牌无效或这台边端已停用");
    }
    const credential = newToken();
    await this.prisma.rpaWorker.update({
      where: { id: worker.id },
      data: { enrollmentTokenHash: null, credentialHash: hashToken(credential), status: "offline" },
    });
    return { worker_token: credential, worker_id: worker.id, name: worker.name };
  }

  async disable(actor: AuthUser, workerId: string, ip?: string) {
    const worker = await this.ownWorker(actor.brandId, workerId);
    await this.prisma.rpaWorker.update({
      where: { id: worker.id },
      data: { status: "disabled", credentialHash: null, enrollmentTokenHash: null, sendTasksAccepted: false },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "rpa.disable",
        objectType: "rpa_worker",
        objectId: worker.id,
        summary: { name: worker.name },
        ip: ip ?? null,
      },
    });
    return { id: worker.id, status: "disabled" };
  }

  async heartbeat(token: string, input: HeartbeatInput) {
    const worker = await this.requireWorker(token);
    const now = new Date();
    const acceptsSend = contractAcceptsSend(input.contractVersion);
    const snapshot = {
      chrome_connected: input.chromeConnected,
      playwright_attached: input.playwrightAttached,
      selector_pack_version: input.selectorPackVersion,
      platforms: input.platforms,
      detected_platforms: input.detectedPlatforms,
      unknown_tab_hosts: input.unknownTabHosts,
      patrol_focus: input.patrolFocus,
      patrol_reason: input.patrolReason,
    };
    await this.prisma.rpaWorker.update({
      where: { id: worker.id },
      data: {
        status: "online",
        hostname: input.hostname,
        version: input.edgeVersion,
        contractVersion: input.contractVersion,
        sendTasksAccepted: acceptsSend,
        lastHeartbeatAt: now,
        snapshot,
      },
    });
    const leases = [];
    for (const accountId of input.accountIds) {
      const account = await this.prisma.platformAccount.findFirst({
        where: { id: accountId, brandId: worker.brandId },
      });
      if (!account) {
        leases.push({ account_id: accountId, outcome: "missing" });
        continue;
      }
      const outcome = await renewAccountLease(this.prisma, { platformAccountId: account.id, workerId: worker.id, now });
      leases.push({ account_id: account.id, outcome });
    }
    await recordPlatformFaults(this.prisma, {
      brandId: worker.brandId,
      platforms: input.platforms,
      riskAccountIds: leases.filter((item) => item.outcome === "blocked").map((item) => item.account_id),
      now,
      webhookUrl: await this.wecom.resolveForBrand(worker.brandId),
    });
    const accounts = await this.prisma.platformAccount.findMany({
      where: { brandId: worker.brandId },
      include: { platform: true },
      orderBy: { createdAt: "asc" },
    });
    const policy = await this.prisma.aiReplyPolicy.findUnique({
      where: { brandId: worker.brandId },
      include: { entries: { orderBy: { createdAt: "asc" } } },
    });
    const audience = policy?.audience === "all" ? "all" : "whitelist";
    const autoSend = await this.replyPolicy.isAutoSendEnabled(worker.brandId);
    const directive = await this.recording.directiveForWorker(worker.brandId, worker.id);
    const recordedPacks = await this.recording.publishedPacksForBrand(worker.brandId);
    return {
      send_tasks: acceptsSend ? "accepted" : "upgrade_required",
      auto_send: autoSend,
      leases,
      accounts: accounts.map((account) => ({
        id: account.id,
        platform_code: account.platform.code,
        name: account.name,
        automation_status: account.automationStatus,
      })),
      reply_audience: audience,
      reply_names: audience === "whitelist" ? policy?.entries.map((entry) => entry.name) ?? [] : [],
      recording: directive.recording,
      probe: directive.probe,
      recorded_packs: recordedPacks.map((item) => ({
        pack_id: item.pack_id,
        platform_code: item.platform_code,
        platform_name: item.platform_name,
        version_no: item.version_no,
        url_patterns: item.document.url_patterns ?? [],
        document: item.document,
      })),
    };
  }

  async ingress(token: string, platformAccountId: string, items: IngressItem[], traceId?: string) {
    const worker = await this.requireWorker(token);
    await this.assertLease(worker.id, platformAccountId);
    const accepted = await acceptIngressBatch(this.prisma, { platformAccountId, traceId, items });
    for (const item of accepted) {
      // 只对顾客新入站跑建议。回读已发送的右侧气泡若误入库，不能再触发自动回复。
      if (item.outcome !== "accepted" || !item.conversationId || item.direction !== "in") continue;
      void this.messages.suggestAfterIngress(item.conversationId).catch((error) => {
        this.log.warn(`入站后建议失败 conversation=${item.conversationId}: ${error instanceof Error ? error.message : "unknown"}`);
      });
    }
    return { items: accepted };
  }

  /**
   * 只返回这台边端已经持有租约的任务。
   * 不把另一台机器没确认的任务改派过来。
   * 人工出站始终可拉；AI 出站仅当管理端 auto_send 开闸。
   */
  async pull(token: string) {
    const worker = await this.requireWorker(token);
    const autoSend = await this.autoSendForBrand(worker.brandId);
    if (!worker.sendTasksAccepted) return { tasks: [], send_tasks: "upgrade_required", auto_send: autoSend };
    const now = new Date();
    const leases = await this.prisma.accountSessionLease.findMany({
      where: { workerId: worker.id, leaseExpiresAt: { gt: now } },
    });
    const heldIds = leases.map((item) => item.platformAccountId);
    const accounts = await this.prisma.platformAccount.findMany({
      where: { id: { in: heldIds }, automationStatus: "active" },
    });
    const runnable = new Set(accounts.map((item) => item.id));
    const tasks = await this.prisma.rpaTask.findMany({
      where: {
        platformAccountId: { in: [...runnable] },
        OR: [
          { status: "pending", OR: [{ workerId: null }, { workerId: worker.id }] },
          { status: "leased", workerId: worker.id },
        ],
      },
      include: { message: { select: { senderType: true } } },
      orderBy: { createdAt: "asc" },
      take: 10,
    });
    const visible = [];
    for (const task of tasks) {
      const senderType = task.message?.senderType ?? null;
      const humanOutbound = senderType === "human";
      // AI / 系统模板仍受管理端自动发送闸门；人工工作台回复不受此限。
      if (!humanOutbound && !autoSend) continue;
      let maySend = false;
      if (task.messageId) {
        const action = await applyClaim(this.prisma, task.messageId, now);
        maySend = action !== "skip";
      }
      if (task.status === "pending") {
        await this.prisma.rpaTask.update({
          where: { id: task.id },
          data: {
            status: "leased",
            workerId: worker.id,
            leaseExpiresAt: new Date(now.getTime() + CLAIM_LEASE_MS),
            attemptCount: { increment: 1 },
          },
        });
      }
      visible.push({
        id: task.id,
        task_type: task.taskType,
        platform_account_id: task.platformAccountId,
        message_id: task.messageId,
        may_send: maySend,
        payload: task.payload,
      });
      if (visible.length >= 5) break;
    }
    return { tasks: visible, send_tasks: "accepted", auto_send: autoSend };
  }

  async ack(
    token: string,
    taskId: string,
    input: { result: "sent" | "not_sent" | "uncertain"; bubbleSeen: boolean; errorCode?: string | null },
  ) {
    const worker = await this.requireWorker(token);
    const task = await this.prisma.rpaTask.findUnique({ where: { id: taskId } });
    if (!task || task.workerId !== worker.id) {
      throw new ApiException(HttpStatus.CONFLICT, "task_owner", "这个任务不属于当前边端，不会改派");
    }
    if (!task.messageId) {
      throw new ApiException(HttpStatus.CONFLICT, "task_without_message", "任务没有对应的出站消息");
    }
    let delivery: "sent" | "claim_failed" | "unknown";
    try {
      delivery = await applyAck(this.prisma, {
        messageId: task.messageId,
        result: input.result,
        bubbleSeen: input.bubbleSeen,
      });
    } catch (error) {
      if (error instanceof ClaimRejected) {
        throw new ApiException(HttpStatus.CONFLICT, error.code, error.message);
      }
      throw error;
    }
    const status = delivery === "sent" ? "succeeded" : delivery === "unknown" ? "unknown" : "pending";
    await this.prisma.rpaTask.update({
      where: { id: task.id },
      data: {
        status,
        errorCode: input.errorCode ?? null,
        leaseExpiresAt: status === "pending" ? null : task.leaseExpiresAt,
      },
    });
    if (delivery === "unknown") {
      const account = await this.prisma.platformAccount.findUnique({ where: { id: task.platformAccountId } });
      if (account) {
        await openSendUnknownIncident(this.prisma, {
          brandId: account.brandId,
          platformAccountId: account.id,
          accountName: account.name,
          webhookUrl: await this.wecom.resolveForBrand(account.brandId),
        });
      }
    }
    return { id: task.id, status, delivery_status: delivery };
  }

  async cancel(actor: AuthUser, taskId: string) {
    const task = await this.prisma.rpaTask.findFirst({
      where: { id: taskId, account: { brandId: actor.brandId }, status: "pending" },
    });
    if (!task) throw new ApiException(HttpStatus.CONFLICT, "task_not_pending", "只有还没领取的任务可以取消");
    await this.prisma.rpaTask.update({ where: { id: task.id }, data: { status: "cancelled" } });
    return { id: task.id, status: "cancelled" };
  }

  private async requireWorker(token: string) {
    if (!token) throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "缺少边端凭证");
    const worker = await this.prisma.rpaWorker.findFirst({ where: { credentialHash: hashToken(token) } });
    if (!worker) throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "边端凭证无效");
    if (worker.status === "disabled") throw new ApiException(HttpStatus.FORBIDDEN, "worker_disabled", "这台边端已停用");
    return worker;
  }

  private async assertLease(workerId: string, platformAccountId: string) {
    const now = new Date();
    const lease = await this.prisma.accountSessionLease.findUnique({ where: { platformAccountId } });
    if (!lease || lease.workerId !== workerId || lease.leaseExpiresAt.getTime() <= now.getTime()) {
      throw new ApiException(HttpStatus.CONFLICT, "lease_required", "没有这台账号的租约，不接收巡检结果");
    }
    const account = await this.prisma.platformAccount.findUnique({ where: { id: platformAccountId } });
    if (account?.automationStatus === "risk_hold") {
      throw new ApiException(HttpStatus.CONFLICT, "account_risk_hold", "账号已被两个边端同时上报，停止接收");
    }
  }

  private async ownWorker(brandId: string, workerId: string) {
    const worker = await this.prisma.rpaWorker.findFirst({ where: { id: workerId, brandId } });
    if (!worker) throw new ApiException(HttpStatus.NOT_FOUND, "worker_missing", "边端不存在");
    return worker;
  }
}

function toWorker(row: {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  hostname: string;
  version: string;
  desiredVersion: string;
  lastHeartbeatAt: Date | null;
  contractVersion: string;
  sendTasksAccepted: boolean;
  snapshot: Prisma.JsonValue;
}, now: Date) {
  const snapshot = asRecord(row.snapshot);
  const platforms = asRecord(snapshot.platforms);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    role: row.role,
    status: workerLiveness(row.status, row.lastHeartbeatAt, now),
    hostname: row.hostname,
    version: row.version,
    desired_version: row.desiredVersion,
    last_heartbeat_at: row.lastHeartbeatAt?.toISOString() ?? null,
    contract_version: row.contractVersion,
    send_tasks_accepted: row.sendTasksAccepted,
    chrome_connected: snapshot.chrome_connected === true,
    playwright_attached: snapshot.playwright_attached === true,
    selector_pack_version: typeof snapshot.selector_pack_version === "string" ? snapshot.selector_pack_version : null,
    meituan_page: typeof platforms.meituan === "string" ? platforms.meituan : "absent",
    douyin_page: typeof platforms.douyin === "string" ? platforms.douyin : "absent",
    detected_platforms: Array.isArray(snapshot.detected_platforms)
      ? snapshot.detected_platforms.filter((item): item is string => typeof item === "string")
      : [],
    unknown_tab_hosts: Array.isArray(snapshot.unknown_tab_hosts)
      ? snapshot.unknown_tab_hosts.filter((item): item is string => typeof item === "string")
      : [],
    patrol_focus: typeof snapshot.patrol_focus === "string" ? snapshot.patrol_focus : "none",
    patrol_reason: typeof snapshot.patrol_reason === "string" ? snapshot.patrol_reason : "",
  };
}

function asRecord(value: Prisma.JsonValue | unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}
