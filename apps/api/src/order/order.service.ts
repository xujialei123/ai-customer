import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  applyOrderDetail,
  gradeLaundryOrders,
  type OrderLookup,
  type SpokenOrder,
  type YlLaundryOrderRow,
} from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { AppEnv } from "../config/env";
import { openOrderApiDownIncident } from "../incident/scan";
import { WecomSettingsService } from "../settings/wecom-settings.service";
import { recordOrderApiFailure, recordOrderApiSuccess } from "./failures";

interface PagePayload {
  records?: YlLaundryOrderRow[];
  total?: number;
}

@Injectable()
export class OrderClient {
  constructor(@Inject(AppEnv) private readonly env: AppEnv) {}

  configured(): boolean {
    return Boolean(this.env.orderApiBaseUrl && this.env.orderApiToken && this.env.orderApiTenantCode);
  }

  /** 只读分页。失败时不重试业务错误，网络错误和 5xx 只再试一次。 */
  async page(searchKey: string): Promise<{ rows: YlLaundryOrderRow[]; total: number }> {
    if (!this.configured()) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "order_unconfigured", "订单接口尚未配置");
    }
    const url = new URL(`biz/cxorderlaundry/page`, ensureSlash(this.env.orderApiBaseUrl!));
    url.searchParams.set("current", "1");
    url.searchParams.set("size", "20");
    url.searchParams.set("searchKey", searchKey);
    const payload = await this.getJson<PagePayload>(url);
    const rows = Array.isArray(payload.records) ? payload.records : [];
    return { rows, total: typeof payload.total === "number" ? payload.total : rows.length };
  }

  /** 唯一命中后按主键拉详情，补列表没有的下单时间等字段。 */
  async detail(orderId: string): Promise<YlLaundryOrderRow> {
    if (!this.configured()) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "order_unconfigured", "订单接口尚未配置");
    }
    const id = orderId.trim();
    if (!id) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "缺少订单主键");
    }
    const url = new URL(`biz/cxorderlaundry/orderLaundryDetail`, ensureSlash(this.env.orderApiBaseUrl!));
    url.searchParams.set("id", id);
    return this.getJson<YlLaundryOrderRow>(url);
  }

  private async getJson<T>(url: URL): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(url, {
          method: "GET",
          headers: {
            token: this.env.orderApiToken!,
            TenCode: this.env.orderApiTenantCode!,
          },
          signal: AbortSignal.timeout(5000),
        });
        if (response.status >= 400 && response.status < 500) {
          throw new ApiException(HttpStatus.BAD_GATEWAY, "order_rejected", "订单接口拒绝了这次查询");
        }
        if (response.status >= 500) {
          lastError = new Error("order 5xx");
          continue;
        }
        const body = (await response.json()) as { code?: number; data?: T };
        if (body.code !== 200 || !body.data) {
          throw new ApiException(HttpStatus.BAD_GATEWAY, "order_rejected", "订单接口没有返回可用结果");
        }
        return body.data;
      } catch (error) {
        if (error instanceof ApiException) throw error;
        lastError = error;
      }
    }
    console.error("order request failed", url.pathname, lastError instanceof Error ? lastError.name : "unknown");
    throw new ApiException(HttpStatus.BAD_GATEWAY, "order_unavailable", "订单接口暂时不可用");
  }
}

@Injectable()
export class OrderService {
  constructor(
    @Inject(OrderClient) private readonly client: OrderClient,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WecomSettingsService) private readonly wecom: WecomSettingsService,
  ) {}

  async search(actor: AuthUser, lookup: OrderLookup, note: { conversationId?: string; reason?: string }) {
    // 未确认身份时：顾客自己报了完整洗衣单号，允许只读查进度；手机号查单仍禁止，避免把别人的单挂到昵称会话上。
    if (note.conversationId) {
      const conversation = await this.prisma.conversation.findFirst({
        where: { id: note.conversationId, brandId: actor.brandId },
        select: { identityStatus: true },
      });
      if (!conversation) {
        throw new ApiException(HttpStatus.NOT_FOUND, "conversation_not_found", "会话不存在");
      }
      if (conversation.identityStatus !== "confirmed" && lookup.key !== "laundry_order_no") {
        throw new ApiException(HttpStatus.CONFLICT, "identity_unconfirmed", "身份未确认，不能查单");
      }
    }
    try {
      const page = await this.client.page(searchKeyOf(lookup));
      let grade = this.gradePage(page, lookup);
      if ((grade.outcome === "full" || grade.outcome === "progress_only") && grade.order.id) {
        // 完整命中再拉详情补下单时间；仅手机号进度也拉，但不改已脱敏字段。
        grade = await this.withDetail(grade);
      }
      recordOrderApiSuccess(actor.brandId);
      if (grade.outcome === "full" || grade.outcome === "progress_only") {
        await this.prisma.orderSnapshot.create({
          data: {
            brandId: actor.brandId,
            conversationId: note.conversationId ?? null,
            provider: "yl",
            externalOrderId: grade.order.id,
            orderNo: grade.order.orderNo,
            statusName: grade.order.statusName,
            progressText: grade.outcome === "progress_only" ? grade.order.statusName : null,
            amount: grade.order.amount ? grade.order.amount : null,
            pickupStoreCode: grade.order.storeId,
            raw: grade.order as object,
          },
        });
      }
      await this.prisma.auditLog.create({
        data: {
          brandId: actor.brandId,
          // 入站自动查单用系统身份，不写不存在的用户外键。
          actorUserId: actor.email === "system@local" ? null : actor.id,
          action: "order.search",
          objectType: "order",
          objectId: note.conversationId ?? null,
          summary: {
            key: lookup.key,
            outcome: grade.outcome,
            reason: note.reason ?? null,
            ordered_at: grade.outcome === "full" || grade.outcome === "progress_only" ? grade.order.orderedAt : null,
          },
          ip: null,
        },
      });
      return grade;
    } catch (error) {
      // 没配地址和身份未确认不算接口挂了。只有真正打到订单接口失败才累计。
      const code = apiCode(error);
      if (code === "order_unavailable" || code === "order_rejected") {
        const streak = recordOrderApiFailure(actor.brandId);
        await openOrderApiDownIncident(this.prisma, {
          brandId: actor.brandId,
          consecutiveFailures: streak,
          webhookUrl: await this.wecom.resolveForBrand(actor.brandId),
        });
      }
      throw error;
    }
  }

  private gradePage(page: { rows: YlLaundryOrderRow[]; total: number }, lookup: OrderLookup) {
    const grade = gradeLaundryOrders(page.rows, lookup);
    // 第一页装不下时，不能把“这页只有一条”当成唯一订单。
    if (page.total > page.rows.length && lookup.key !== "laundry_order_no") {
      return { outcome: "need_suffix" as const, message: "匹配范围太大，请提供完整洗衣单号。" };
    }
    if (page.total > page.rows.length && lookup.key === "laundry_order_no" && grade.outcome !== "full") {
      return { outcome: "no_match" as const, message: "没有在返回结果里精确对上这个洗衣单号。" };
    }
    return grade;
  }

  /** 详情失败不吞掉列表命中：仍返回可说字段，只是没有下单时间。 */
  private async withDetail<T extends { outcome: "full" | "progress_only"; order: SpokenOrder }>(grade: T): Promise<T> {
    try {
      const detail = await this.client.detail(grade.order.id);
      return { ...grade, order: applyOrderDetail(grade.order, detail) };
    } catch (error) {
      console.error("order detail enrich failed", apiCode(error) ?? (error instanceof Error ? error.name : "unknown"));
      return grade;
    }
  }
}

function searchKeyOf(lookup: OrderLookup): string {
  if (lookup.key === "laundry_order_no") return lookup.orderNo.trim();
  return lookup.phone.replace(/\D/g, "");
}

/** 基地址可能已经带 /api，不能用 URL 以 / 开头的路径把这段前缀吃掉。 */
function ensureSlash(base: string): string {
  return base.endsWith("/") ? base : `${base}/`;
}

function apiCode(error: unknown): string | null {
  if (!(error instanceof ApiException)) return null;
  const body = error.getResponse();
  if (!(body && typeof body === "object")) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}
