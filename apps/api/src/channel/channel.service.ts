import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { parseProductCsv, type ProductImportError } from "./product-import";

const ACCOUNT_STATUSES = ["active", "login_required", "risk_hold", "page_drift", "paused"] as const;

@Injectable()
export class ChannelService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listAccounts(actor: AuthUser) {
    const rows = await this.prisma.platformAccount.findMany({
      where: { brandId: actor.brandId },
      include: { platform: true },
      orderBy: { createdAt: "desc" },
    });
    return { items: rows.map(toAccount), next_cursor: null };
  }

  async createAccount(
    actor: AuthUser,
    input: { platform_code: string; name: string; external_account?: string | null },
    ip?: string,
  ) {
    const platform = await this.prisma.platform.findUnique({ where: { code: input.platform_code } });
    if (!platform) throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "平台未预置");
    const account = await this.prisma.platformAccount.create({
      data: {
        brandId: actor.brandId,
        platformId: platform.id,
        name: input.name,
        externalAccount: emptyToNull(input.external_account),
        // 新登记默认暂停。接入真实页面之前不能自动回复。
        automationStatus: "paused",
        statusReason: "新登记，尚未开始巡检",
      },
      include: { platform: true },
    });
    await this.audit(actor, "platform_account.create", account.id, { platform: input.platform_code }, ip);
    return toAccount(account);
  }

  async updateAccount(actor: AuthUser, id: string, input: { name?: string }, ip?: string) {
    await this.requireAccount(actor.brandId, id);
    const account = await this.prisma.platformAccount.update({
      where: { id },
      data: { name: input.name },
      include: { platform: true },
    });
    await this.audit(actor, "platform_account.update", id, { name: input.name ?? null }, ip);
    return toAccount(account);
  }

  async pause(actor: AuthUser, id: string, reason: string | undefined, ip?: string) {
    await this.requireAccount(actor.brandId, id);
    const account = await this.prisma.platformAccount.update({
      where: { id },
      data: { automationStatus: "paused", statusReason: reason ?? "人工暂停" },
      include: { platform: true },
    });
    await this.audit(actor, "platform_account.pause", id, { reason: reason ?? null }, ip);
    return toAccount(account);
  }

  /**
   * 新登记默认暂停。确认本机 Chrome 已登录对应经营宝/来客后，人工点启用才开始租约与入库。
   * 登录失效 / 页面失效不能用这个接口硬改回。
   */
  async activate(actor: AuthUser, id: string, reason: string | undefined, ip?: string) {
    const existing = await this.requireAccount(actor.brandId, id);
    if (existing.automationStatus === "active") {
      const current = await this.prisma.platformAccount.findUniqueOrThrow({
        where: { id },
        include: { platform: true },
      });
      return toAccount(current);
    }
    if (existing.automationStatus !== "paused") {
      throw new ApiException(
        HttpStatus.CONFLICT,
        "conflict",
        existing.automationStatus === "risk_hold"
          ? "风控暂停请用「恢复」并填写原因"
          : "当前状态不能直接启用，请先处理登录或页面异常",
      );
    }
    const account = await this.prisma.platformAccount.update({
      where: { id },
      data: { automationStatus: "active", statusReason: reason ?? "人工启用巡检" },
      include: { platform: true },
    });
    await this.audit(actor, "platform_account.activate", id, { reason: reason ?? null }, ip);
    return toAccount(account);
  }

  /**
   * 只有风控暂停能走恢复，并且必须写原因。
   * 登录失效和页面结构失效不能靠这个接口直接改回可发送。
   */
  async recover(actor: AuthUser, id: string, reason: string, ip?: string) {
    const existing = await this.requireAccount(actor.brandId, id);
    if (existing.automationStatus !== "risk_hold") {
      throw new ApiException(HttpStatus.CONFLICT, "conflict", "只有风控暂停的账号可以恢复");
    }
    const account = await this.prisma.platformAccount.update({
      where: { id },
      data: { automationStatus: "active", statusReason: reason },
      include: { platform: true },
    });
    await this.audit(actor, "platform_account.recover", id, { reason }, ip);
    return toAccount(account);
  }

  async listProducts(actor: AuthUser, reviewStatus?: string) {
    const rows = await this.prisma.platformProduct.findMany({
      where: { account: { brandId: actor.brandId }, reviewStatus },
      include: { account: { include: { platform: true } }, store: true },
      orderBy: { createdAt: "desc" },
    });
    return { items: rows.map(toProduct), next_cursor: null };
  }

  async createProduct(
    actor: AuthUser,
    input: { platform_account_id: string; external_product_id: string; name: string; store_id?: string | null },
    ip?: string,
  ) {
    await this.requireAccount(actor.brandId, input.platform_account_id);
    if (input.store_id) {
      const store = await this.prisma.store.findFirst({ where: { id: input.store_id, brandId: actor.brandId } });
      if (!store) throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "门店不存在");
    }
    const product = await this.prisma.platformProduct.create({
      data: {
        platformAccountId: input.platform_account_id,
        externalProductId: input.external_product_id,
        name: input.name,
        storeId: input.store_id ?? null,
        reviewStatus: "draft",
      },
      include: { account: { include: { platform: true } }, store: true },
    });
    await this.audit(actor, "platform_product.create", product.id, { external_product_id: product.externalProductId }, ip);
    return toProduct(product);
  }

  async approveProduct(actor: AuthUser, id: string, ip?: string) {
    const existing = await this.prisma.platformProduct.findFirst({
      where: { id, account: { brandId: actor.brandId } },
    });
    if (!existing) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "商品映射不存在");
    const product = await this.prisma.platformProduct.update({
      where: { id },
      data: { reviewStatus: "approved", reviewedBy: actor.id, reviewedAt: new Date() },
      include: { account: { include: { platform: true } }, store: true },
    });
    await this.audit(actor, "platform_product.approve", id, {}, ip);
    return toProduct(product);
  }

  /**
   * 导入只生成草稿。账号或门店对不上的行留在失败列表里，不把商品号直接审过。
   */
  async importProducts(actor: AuthUser, csv: string, ip?: string) {
    const parsed = parseProductCsv(csv);
    const accounts = await this.prisma.platformAccount.findMany({
      where: { brandId: actor.brandId },
      select: { id: true, name: true },
    });
    const stores = await this.prisma.store.findMany({
      where: { brandId: actor.brandId },
      select: { id: true, storeCode: true },
    });
    const accountByName = new Map(accounts.map((account) => [account.name, account.id]));
    const storeByCode = new Map(stores.map((store) => [store.storeCode, store.id]));
    const created: { row: number; external_product_id: string }[] = [];
    const errors: ProductImportError[] = [...parsed.errors];
    for (const item of parsed.rows) {
      const accountId = accountByName.get(item.accountName);
      if (!accountId) {
        errors.push({ row: item.row, external_product_id: item.externalProductId, message: "平台账号不存在" });
        continue;
      }
      const storeId = item.storeCode ? storeByCode.get(item.storeCode) : null;
      if (item.storeCode && !storeId) {
        errors.push({ row: item.row, external_product_id: item.externalProductId, message: "门店不存在" });
        continue;
      }
      try {
        await this.createProduct(actor, {
          platform_account_id: accountId,
          external_product_id: item.externalProductId,
          name: item.name,
          store_id: storeId,
        }, ip);
        created.push({ row: item.row, external_product_id: item.externalProductId });
      } catch (error) {
        const duplicate = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
        errors.push({
          row: item.row,
          external_product_id: item.externalProductId,
          message: duplicate ? "这个商品号已经有映射" : "这一行没有写入",
        });
      }
    }
    errors.sort((left, right) => left.row - right.row);
    return { created, errors };
  }

  private async requireAccount(brandId: string, id: string) {
    const account = await this.prisma.platformAccount.findFirst({ where: { id, brandId } });
    if (!account) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "平台账号不存在");
    if (!ACCOUNT_STATUSES.includes(account.automationStatus as (typeof ACCOUNT_STATUSES)[number])) {
      throw new ApiException(HttpStatus.CONFLICT, "conflict", "账号状态无法识别");
    }
    return account;
  }

  private audit(actor: AuthUser, action: string, objectId: string, summary: object, ip?: string) {
    return this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: "channel",
        objectId,
        summary,
        ip: ip ?? null,
      },
    });
  }
}

function toAccount(account: {
  id: string;
  name: string;
  externalAccount: string | null;
  automationStatus: string;
  statusReason: string | null;
  boundWorkerId: string | null;
  lastLoginOkAt: Date | null;
  platform: { code: string; name: string };
}) {
  return {
    id: account.id,
    name: account.name,
    platform_code: account.platform.code,
    platform_name: account.platform.name,
    external_account: account.externalAccount,
    automation_status: account.automationStatus,
    status_reason: account.statusReason,
    bound_worker_id: account.boundWorkerId,
    last_login_ok_at: account.lastLoginOkAt,
  };
}

function toProduct(product: {
  id: string;
  externalProductId: string;
  name: string;
  reviewStatus: string;
  storeId: string | null;
  account: { name: string; platform: { code: string } };
  store: { name: string } | null;
}) {
  return {
    id: product.id,
    external_product_id: product.externalProductId,
    name: product.name,
    review_status: product.reviewStatus,
    store_id: product.storeId,
    store_name: product.store?.name ?? null,
    platform_code: product.account.platform.code,
    account_name: product.account.name,
  };
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
