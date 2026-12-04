import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import { sealPhone } from "../common/phone-cipher";
import type { AuthUser } from "../common/request-context";
import { parseStoreCsv, type StoreImportError } from "./store-import";
import { AppEnv } from "../config/env";

export interface StoreInput {
  store_code: string;
  name: string;
  address: string;
  contact_name?: string;
  contact_phone?: string;
  region?: string;
  status?: "active" | "paused" | "closed";
  opened_on?: string;
  sales_staff_id?: string | null;
  remark?: string;
  saas_store_id?: string | null;
  pickup_notice?: string;
}

@Injectable()
export class OrgService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppEnv) private readonly env: AppEnv,
  ) {}

  async brand(actor: AuthUser) {
    const brand = await this.prisma.brand.findUnique({ where: { id: actor.brandId } });
    if (!brand) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "品牌不存在");
    return { id: brand.id, name: brand.name, code: brand.code, status: brand.status };
  }

  async listStores(actor: AuthUser, query: { q?: string; status?: string; region?: string }) {
    const stores = await this.prisma.store.findMany({
      where: {
        brandId: actor.brandId,
        status: query.status,
        region: query.region,
        ...(query.q
          ? { OR: [{ name: { contains: query.q } }, { storeCode: { contains: query.q } }] }
          : {}),
      },
      orderBy: { storeCode: "asc" },
      take: 100,
    });
    return { items: stores.map(toStore), next_cursor: null };
  }

  async getStore(actor: AuthUser, id: string) {
    const store = await this.requireStore(actor.brandId, id);
    const [approvedProducts, orderLinks] = await Promise.all([
      this.prisma.platformProduct.count({ where: { storeId: id, reviewStatus: "approved" } }),
      this.prisma.store.count({ where: { id, saasStoreId: { not: null } } }),
    ]);
    return { ...toStore(store), approved_product_count: approvedProducts, linked_saas_store: orderLinks > 0 };
  }

  async createStore(actor: AuthUser, input: StoreInput, ip?: string) {
    const phone = this.optionalPhone(input.contact_phone);
    const store = await this.prisma.store.create({
      data: {
        brandId: actor.brandId,
        storeCode: input.store_code,
        name: input.name,
        address: input.address,
        contactName: input.contact_name,
        ...phone,
        region: input.region,
        status: input.status ?? "active",
        openedOn: input.opened_on ? new Date(input.opened_on) : null,
        salesStaffId: input.sales_staff_id ?? null,
        remark: input.remark,
        saasStoreId: emptyToNull(input.saas_store_id),
        pickupNotice: input.pickup_notice,
      },
    });
    await this.audit(actor, "store.create", store.id, { store_code: store.storeCode }, ip);
    return toStore(store);
  }

  /**
   * 逐行写入。校验失败和编号冲突留在 errors 里，已经成功的行不回滚。
   * 不能因为一行坏了就让整张表看起来像没导入。
   */
  async importStores(actor: AuthUser, csv: string, ip?: string) {
    const parsed = parseStoreCsv(csv);
    const created: { row: number; store_code: string }[] = [];
    const errors: StoreImportError[] = [...parsed.errors];
    for (const item of parsed.rows) {
      try {
        await this.createStore(actor, item.input, ip);
        created.push({ row: item.row, store_code: item.input.store_code });
      } catch (error) {
        const duplicate = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
        errors.push({
          row: item.row,
          store_code: item.input.store_code,
          message: duplicate ? "编号已存在" : "这一行没有写入",
        });
      }
    }
    errors.sort((a, b) => a.row - b.row);
    return { created, errors };
  }

  async updateStore(actor: AuthUser, id: string, input: Partial<StoreInput>, ip?: string) {
    const existing = await this.requireStore(actor.brandId, id);
    const phone = input.contact_phone === undefined ? undefined : this.optionalPhone(input.contact_phone);
    const store = await this.prisma.store.update({
      where: { id },
      data: {
        storeCode: input.store_code,
        name: input.name,
        address: input.address,
        contactName: input.contact_name,
        ...phoneFields(phone),
        region: input.region,
        status: input.status,
        openedOn: input.opened_on ? new Date(input.opened_on) : undefined,
        salesStaffId: input.sales_staff_id,
        remark: input.remark,
        saasStoreId: input.saas_store_id === undefined ? undefined : emptyToNull(input.saas_store_id),
        pickupNotice: input.pickup_notice,
        closedAt: input.status === "closed" ? new Date() : input.status ? null : undefined,
      },
    });
    if (input.name && input.name !== existing.name) {
      await this.prisma.storeNameChange.create({
        data: { storeId: id, oldName: existing.name, newName: input.name },
      });
    }
    await this.audit(actor, "store.update", id, { status: input.status ?? null }, ip);
    return toStore(store);
  }

  async listStaff(actor: AuthUser) {
    const rows = await this.prisma.salesStaff.findMany({
      where: { brandId: actor.brandId },
      orderBy: { name: "asc" },
    });
    return { items: rows.map(toStaff), next_cursor: null };
  }

  async createStaff(actor: AuthUser, input: { name: string; phone?: string; remark?: string }, ip?: string) {
    const phone = this.optionalPhone(input.phone);
    const row = await this.prisma.salesStaff.create({
      data: {
        brandId: actor.brandId,
        name: input.name,
        phoneCipher: phone?.contactPhoneCipher,
        phoneHmac: phone?.contactPhoneHmac,
        phoneMask: phone?.contactPhoneMask,
        remark: input.remark,
      },
    });
    await this.audit(actor, "sales_staff.create", row.id, { name: row.name }, ip);
    return toStaff(row);
  }

  async updateStaff(
    actor: AuthUser,
    id: string,
    input: { name?: string; phone?: string; status?: "active" | "left"; remark?: string },
    ip?: string,
  ) {
    const existing = await this.prisma.salesStaff.findFirst({ where: { id, brandId: actor.brandId } });
    if (!existing) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "业务人员不存在");
    const phone = input.phone === undefined ? undefined : this.optionalPhone(input.phone);
    const row = await this.prisma.salesStaff.update({
      where: { id },
      data: {
        name: input.name,
        status: input.status,
        remark: input.remark,
        phoneCipher: phone?.contactPhoneCipher,
        phoneHmac: phone?.contactPhoneHmac,
        phoneMask: phone?.contactPhoneMask,
      },
    });
    await this.audit(actor, "sales_staff.update", id, { status: input.status ?? null }, ip);
    return toStaff(row);
  }

  private optionalPhone(phone: string | undefined) {
    if (!phone) return undefined;
    if (!this.env.appMasterKey) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "not_configured", "未配置手机号主密钥，拒绝保存明文");
    }
    const sealed = sealPhone(phone, this.env.appMasterKey);
    return {
      contactPhoneCipher: sealed.cipher,
      contactPhoneHmac: sealed.hmac,
      contactPhoneMask: sealed.mask,
    };
  }

  private async requireStore(brandId: string, id: string) {
    const store = await this.prisma.store.findFirst({ where: { id, brandId } });
    if (!store) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "门店不存在");
    return store;
  }

  private audit(actor: AuthUser, action: string, objectId: string, summary: Prisma.InputJsonObject, ip?: string) {
    return this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: "store",
        objectId,
        summary,
        ip: ip ?? null,
      },
    });
  }
}

function phoneFields(
  phone:
    | { contactPhoneCipher: string; contactPhoneHmac: string; contactPhoneMask: string }
    | undefined,
) {
  if (!phone) return {};
  return phone;
}

function toStore(store: {
  id: string;
  storeCode: string;
  name: string;
  address: string;
  contactName: string | null;
  contactPhoneMask: string | null;
  region: string | null;
  status: string;
  openedOn: Date | null;
  salesStaffId: string | null;
  remark: string | null;
  saasStoreId: string | null;
  pickupNotice: string | null;
}) {
  return {
    id: store.id,
    store_code: store.storeCode,
    name: store.name,
    address: store.address,
    contact_name: store.contactName,
    contact_phone: store.contactPhoneMask,
    region: store.region,
    status: store.status,
    opened_on: store.openedOn ? store.openedOn.toISOString().slice(0, 10) : null,
    sales_staff_id: store.salesStaffId,
    remark: store.remark,
    saas_store_id: store.saasStoreId,
    pickup_notice: store.pickupNotice,
  };
}

function toStaff(row: { id: string; name: string; phoneMask: string | null; status: string; remark: string | null }) {
  return { id: row.id, name: row.name, phone: row.phoneMask, status: row.status, remark: row.remark };
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
