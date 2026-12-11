import { createReadStream, statSync } from "node:fs";
import { Body, Controller, Get, Headers, Inject, Param, Post, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { Public, RequirePermissions } from "../identity/guards";
import type { IngressItem } from "../message/ingress";
import { RpaService } from "./rpa.service";

const pageState = z.enum(["absent", "ready", "login_required", "page_broken"]);

const heartbeatSchema = z.object({
  contract_version: z.string().min(1).max(20),
  edge_version: z.string().max(40).optional(),
  hostname: z.string().max(120).optional(),
  chrome_connected: z.boolean(),
  playwright_attached: z.boolean(),
  selector_pack_version: z.string().max(40),
  platforms: z.object({ meituan: pageState, douyin: pageState }).strict(),
  /** 指纹命中的已知平台码（含占位平台）。未知站点不进这里。 */
  detected_platforms: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  /** 未命中指纹的标签主机，仅观测，不触发收发。 */
  unknown_tab_hosts: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  patrol_focus: z.enum(["meituan", "douyin", "none"]),
  patrol_reason: z.string().max(200),
  /** 美团/抖音 + 录制平台账号；上限放宽到 5。 */
  account_ids: z.array(z.string().uuid()).max(5).optional(),
}).strict();

const registerSchema = z.object({ registration_token: z.string().min(20).max(200) }).strict();

const downloadTicketSchema = z.object({ kind: z.enum(["zip", "installer"]) }).strict();

const ingressItem = z.object({
  client_item_id: z.string().min(1).max(80),
  platform_message_id: z.string().max(120).nullable().optional(),
  platform_conversation_key: z.string().min(1).max(160),
  platform_customer_key: z.string().min(1).max(160),
  identity_level: z.enum(["strong", "weak", "nickname_only"]),
  nickname: z.string().max(80).nullable().optional(),
  direction: z.enum(["in", "out"]),
  sender_type: z.enum(["customer", "ai", "human", "system_template", "platform_system"]),
  message_type: z.enum(["text", "image", "video", "file", "emoji", "system", "order_card", "unknown"]),
  content_text: z.string().max(2000).nullable().optional(),
  media_url: z.string().url().max(2000).nullable().optional(),
  received_at: z.string().datetime().optional(),
}).strict();

const ingressSchema = z.object({
  platform_account_id: z.string().uuid(),
  items: z.array(ingressItem).min(1).max(20),
}).strict();

const ackSchema = z.object({
  result: z.enum(["sent", "not_sent", "uncertain"]),
  bubble_seen: z.boolean(),
  error_code: z.string().max(80).nullable().optional(),
}).strict();

@Controller()
export class RpaController {
  constructor(@Inject(RpaService) private readonly rpa: RpaService) {}

  @Get("rpa/workers")
  @RequirePermissions("rpa.read")
  list(@Req() request: Request) {
    return this.rpa.list(request.user!);
  }

  @Post("rpa/workers/:id/enrollment")
  @RequirePermissions("rpa.write")
  enroll(@Param("id") id: string, @Req() request: Request) {
    return this.rpa.issueEnrollment(request.user!, id, request.ip);
  }

  @Post("rpa/workers/:id/disable")
  @RequirePermissions("rpa.write")
  disable(@Param("id") id: string, @Req() request: Request) {
    return this.rpa.disable(request.user!, id, request.ip);
  }

  /** 两种安装包是否可下：zip 脚本包 / Windows 安装程序。 */
  @Get("rpa/edge-kit/status")
  @RequirePermissions("rpa.read")
  edgeKitStatus() {
    return this.rpa.edgeKitAvailability();
  }

  /** 管理端下载边端 ZIP 脚本包（需本机 Node，解压后跑 bat）。 */
  @Get("rpa/edge-kit")
  @RequirePermissions("rpa.read")
  downloadEdgeKit() {
    const path = this.rpa.requireEdgeRuntimeZipPath();
    const size = statSync(path).size;
    const stream = createReadStream(path);
    return new StreamableFile(stream, {
      type: "application/zip",
      disposition: `attachment; filename="aic-edge-win.zip"`,
      length: size,
    });
  }

  /** 管理端下载 Windows 独立安装包（自带 Node，双击 Setup）。 */
  @Get("rpa/edge-kit/installer")
  @RequirePermissions("rpa.read")
  downloadEdgeInstaller() {
    const path = this.rpa.requireEdgeInstallerExePath();
    const size = statSync(path).size;
    const stream = createReadStream(path);
    return new StreamableFile(stream, {
      type: "application/octet-stream",
      disposition: `attachment; filename="AIC-Edge-Setup-x64.exe"`,
      length: size,
    });
  }

  /** 取短效下载票：管理端拿到 URL 后交给浏览器原生下载，避免大文件走 fetch 内存。 */
  @Post("rpa/edge-kit/download-ticket")
  @RequirePermissions("rpa.read")
  downloadTicket(@Body() body: unknown, @Req() request: Request) {
    const { kind } = downloadTicketSchema.parse(body);
    return this.rpa.issueEdgeDownloadTicket(request.user!, kind);
  }

  /** 凭票下载（不带 Bearer，票据 3 分钟过期）。 */
  @Get("rpa/edge-kit/download")
  @Public()
  downloadByTicket(@Query("ticket") ticket: string) {
    const file = this.rpa.resolveEdgeDownloadTicket(ticket);
    return new StreamableFile(createReadStream(file.path), {
      type: file.contentType,
      disposition: `attachment; filename="${file.fileName}"`,
      length: statSync(file.path).size,
    });
  }

  @Post("rpa/workers/register")
  @Public()
  register(@Body() body: unknown) {
    return this.rpa.register(registerSchema.parse(body).registration_token);
  }

  @Post("rpa/workers/heartbeat")
  @Public()
  heartbeat(@Body() body: unknown, @Headers("authorization") authorization?: string) {
    const parsed = heartbeatSchema.parse(body);
    return this.rpa.heartbeat(bearer(authorization), {
      contractVersion: parsed.contract_version,
      edgeVersion: parsed.edge_version ?? "",
      hostname: parsed.hostname ?? "",
      chromeConnected: parsed.chrome_connected,
      playwrightAttached: parsed.playwright_attached,
      selectorPackVersion: parsed.selector_pack_version,
      platforms: parsed.platforms,
      detectedPlatforms: parsed.detected_platforms ?? [],
      unknownTabHosts: parsed.unknown_tab_hosts ?? [],
      patrolFocus: parsed.patrol_focus,
      patrolReason: parsed.patrol_reason,
      accountIds: parsed.account_ids ?? [],
    });
  }

  @Post("rpa/ingress/messages")
  @Public()
  ingress(@Body() body: unknown, @Req() request: Request, @Headers("authorization") authorization?: string) {
    const parsed = ingressSchema.parse(body);
    const items: IngressItem[] = parsed.items.map((item) => ({
      clientItemId: item.client_item_id,
      platformMessageId: item.platform_message_id,
      platformConversationKey: item.platform_conversation_key,
      platformCustomerKey: item.platform_customer_key,
      identityLevel: item.identity_level,
      nickname: item.nickname,
      direction: item.direction,
      senderType: item.sender_type,
      messageType: item.message_type,
      contentText: item.content_text,
      mediaUrl: item.media_url,
      receivedAt: item.received_at ? new Date(item.received_at) : new Date(),
    }));
    return this.rpa.ingress(bearer(authorization), parsed.platform_account_id, items, request.traceId);
  }

  @Get("rpa/tasks/pull")
  @Public()
  pull(@Headers("authorization") authorization?: string) {
    return this.rpa.pull(bearer(authorization));
  }

  @Post("rpa/tasks/:id/ack")
  @Public()
  ack(@Param("id") id: string, @Body() body: unknown, @Headers("authorization") authorization?: string) {
    const parsed = ackSchema.parse(body);
    return this.rpa.ack(bearer(authorization), id, {
      result: parsed.result,
      bubbleSeen: parsed.bubble_seen,
      errorCode: parsed.error_code,
    });
  }

  @Post("rpa/tasks/:id/cancel")
  @RequirePermissions("rpa.operate")
  cancel(@Param("id") id: string, @Req() request: Request) {
    return this.rpa.cancel(request.user!, id);
  }
}

function bearer(header?: string): string {
  if (!header?.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}
