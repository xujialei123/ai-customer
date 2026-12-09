import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { webhookTail, wecomAccepted } from "@aic/contracts";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";
import { openSecret, sealSecret } from "../common/secret-cipher";
import { AppEnv } from "../config/env";
import { postWecom } from "../notify/enqueue";

type DbClient = PrismaClient | Prisma.TransactionClient;

export type WecomSource = "database" | "env" | "none";

export type WecomPublicSettings = {
  configured: boolean;
  source: WecomSource;
  tail: string | null;
  has_brand_webhook: boolean;
  env_configured: boolean;
};

/** 从库密文或环境变量解析值班群 Webhook。库内优先。完整地址不进审计摘要。 */
export async function resolveWecomWebhookUrl(
  db: DbClient,
  brandId: string,
  options?: { envFallback?: string; masterKey?: string },
): Promise<string | undefined> {
  const row = await db.wecomSetting.findUnique({
    where: { brandId },
    select: { webhookCiphertext: true },
  });
  const cipher = row?.webhookCiphertext?.trim();
  if (cipher && options?.masterKey) {
    try {
      const opened = openSecret(cipher, options.masterKey).trim();
      if (opened) return opened;
    } catch {
      // 密文坏了时回退环境变量，避免整条通知链路挂死。
    }
  }
  const fallback = options?.envFallback?.trim();
  return fallback || undefined;
}

@Injectable()
export class WecomSettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppEnv) private readonly env: AppEnv,
  ) {}

  /** 给页面：是否已配、来源、末四位。完整 URL 永不返回。 */
  async get(actor: AuthUser): Promise<WecomPublicSettings> {
    return this.present(actor.brandId);
  }

  async resolveForBrand(brandId: string): Promise<string | undefined> {
    return resolveWecomWebhookUrl(this.prisma, brandId, {
      envFallback: this.env.wecomWebhookUrl,
      masterKey: this.env.appMasterKey,
    });
  }

  /**
   * 保存或清除品牌级 Webhook。
   * webhook_url 有值则加密入库；clear=true 清除库内配置后回退环境变量。
   */
  async save(
    actor: AuthUser,
    input: { webhook_url?: string | null; clear?: boolean },
    ip?: string,
  ): Promise<WecomPublicSettings> {
    if (!this.env.appMasterKey) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "master_key_missing", "未配置 APP_MASTER_KEY，无法加密保存 Webhook");
    }
    if (input.clear) {
      await this.prisma.wecomSetting.upsert({
        where: { brandId: actor.brandId },
        create: { brandId: actor.brandId, webhookCiphertext: null, updatedBy: actor.id },
        update: { webhookCiphertext: null, updatedBy: actor.id },
      });
      await this.audit(actor, "wecom.clear", ip);
      return this.present(actor.brandId);
    }

    const url = (input.webhook_url ?? "").trim();
    if (!url) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "请粘贴完整的群机器人 Webhook 地址，或选择清除品牌配置");
    }
    assertWecomWebhookUrl(url);
    await this.prisma.wecomSetting.upsert({
      where: { brandId: actor.brandId },
      create: {
        brandId: actor.brandId,
        webhookCiphertext: sealSecret(url, this.env.appMasterKey),
        updatedBy: actor.id,
      },
      update: {
        webhookCiphertext: sealSecret(url, this.env.appMasterKey),
        updatedBy: actor.id,
      },
    });
    await this.audit(actor, "wecom.update", ip);
    return this.present(actor.brandId);
  }

  /** 向当前生效地址发一条测试 markdown。不记业务通知表，避免污染值班列表。 */
  async test(actor: AuthUser, input?: { webhook_url?: string | null }): Promise<{ ok: boolean; message: string }> {
    let webhook = (input?.webhook_url ?? "").trim();
    if (webhook) {
      assertWecomWebhookUrl(webhook);
    } else {
      webhook = (await this.resolveForBrand(actor.brandId)) ?? "";
    }
    if (!webhook) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "wecom_unconfigured", "还没有可用的值班群 Webhook（品牌配置与环境变量都为空）");
    }
    const markdown = [
      "### 客服系统连通测试",
      `品牌配置页发起 · ${new Date().toLocaleString("zh-CN", { hour12: false })}`,
      "若你能看到这条，说明值班群机器人可用。群里回复不会改变会话状态。",
    ].join("\n");
    try {
      const response = await postWecom(webhook, markdown);
      if (wecomAccepted(response)) {
        await this.audit(actor, "wecom.test", undefined, { ok: true });
        return { ok: true, message: "已发送测试消息，请到值班群确认" };
      }
      const code = typeof response === "object" && response && "errcode" in response
        ? String((response as { errcode: unknown }).errcode)
        : "unknown";
      await this.audit(actor, "wecom.test", undefined, { ok: false, code });
      return { ok: false, message: `企微返回失败（errcode=${code}），请核对地址是否仍有效` };
    } catch (error) {
      await this.audit(actor, "wecom.test", undefined, { ok: false });
      throw new ApiException(
        HttpStatus.BAD_GATEWAY,
        "wecom_send_failed",
        error instanceof Error ? error.message : "请求企微失败",
      );
    }
  }

  private async present(brandId: string): Promise<WecomPublicSettings> {
    const row = await this.prisma.wecomSetting.findUnique({
      where: { brandId },
      select: { webhookCiphertext: true },
    });
    const hasBrand = Boolean(row?.webhookCiphertext);
    const envConfigured = Boolean(this.env.wecomWebhookUrl?.trim());
    let brandUrl: string | undefined;
    if (hasBrand && this.env.appMasterKey) {
      try {
        brandUrl = openSecret(row!.webhookCiphertext!, this.env.appMasterKey).trim() || undefined;
      } catch {
        brandUrl = undefined;
      }
    }
    const effective = brandUrl || this.env.wecomWebhookUrl?.trim() || undefined;
    const source: WecomSource = brandUrl ? "database" : effective ? "env" : "none";
    return {
      configured: Boolean(effective),
      source,
      tail: webhookTail(effective),
      has_brand_webhook: Boolean(brandUrl),
      env_configured: envConfigured,
    };
  }

  private async audit(
    actor: AuthUser,
    action: string,
    ip?: string,
    summary: Record<string, unknown> = {},
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: "wecom_setting",
        objectId: actor.brandId,
        summary: { ...summary, changed: "webhook" },
        ip: ip ?? null,
      },
    });
  }
}

/** 只接受企微群机器人 webhook 形态，避免误把别的密钥贴进来。 */
export function assertWecomWebhookUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "Webhook 不是合法 URL");
  }
  if (parsed.protocol !== "https:") {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "Webhook 必须是 https 地址");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "qyapi.weixin.qq.com" && !host.endsWith(".weixin.qq.com")) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "请使用企业微信群机器人 Webhook（qyapi.weixin.qq.com）");
  }
  if (!parsed.pathname.includes("/cgi-bin/webhook/send") || !parsed.searchParams.get("key")) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "地址应包含 /cgi-bin/webhook/send?key=…");
  }
}
