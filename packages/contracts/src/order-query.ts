/**
 * 全部订单接口的 searchKey 是模糊搜索。
 * 这里只承认精确对上的洗衣单号或联系手机号，避免把同名、物流单或订单标题当成客户的订单。
 */

export interface YlLaundryOrderRow {
  id?: string | null;
  orderNo?: string | null;
  orderStatusName?: string | null;
  payBalance?: string | number | null;
  orderBalance?: string | number | null;
  storeId?: string | null;
  storeName?: string | null;
  clothingNum?: number | null;
  contactPhone?: string | null;
  /** 详情接口的下单时间；列表有时也会带，但不能用支付时间冒充。 */
  createTime?: string | null;
}

export type OrderLookup =
  | { key: "laundry_order_no"; orderNo: string }
  | { key: "phone"; phone: string }
  | { key: "phone_and_suffix"; phone: string; orderNoSuffix: string };

/** 从顾客原文抽查单槽位。优先完整洗衣单号，其次手机号加后四位，最后仅手机号。 */
export function extractOrderLookup(text: string): OrderLookup | null {
  const raw = text.normalize("NFKC").trim();
  if (!raw) return null;

  const labeled = raw.match(/(?:洗衣单号|订单号|单号)\s*[:：#]?\s*([A-Za-z0-9_-]{6,})/i);
  if (labeled?.[1]) return { key: "laundry_order_no", orderNo: labeled[1] };

  const yl = raw.match(/\byl_[A-Za-z0-9]{6,}\b/i);
  if (yl?.[0]) return { key: "laundry_order_no", orderNo: yl[0] };

  const ly = raw.match(/\bLY\d{6,}\b/i);
  if (ly?.[0]) return { key: "laundry_order_no", orderNo: ly[0] };

  const phone = raw.match(/(?<!\d)(1[3-9]\d{9})(?!\d)/);
  const suffix = raw.match(/(?:后\s*四\s*位|单号后四位|尾号)\s*[:：]?\s*(\d{4})/);
  if (phone?.[1] && suffix?.[1]) {
    return { key: "phone_and_suffix", phone: phone[1], orderNoSuffix: suffix[1] };
  }
  if (phone?.[1] && /查|进度|订单|洗衣/.test(raw)) {
    return { key: "phone", phone: phone[1] };
  }
  return null;
}

/** 给客服工作台和后续 AI 共用的可说字段。不含地址、提成、司机和完整手机号。 */
export interface SpokenOrder {
  id: string;
  orderNo: string | null;
  statusName: string;
  amount: string | null;
  amountKind: "paid" | "order" | null;
  storeId: string | null;
  storeName: string | null;
  clothingCount: number | null;
  maskedPhone: string | null;
  /** 来自详情 createTime；未拉详情时为 null。 */
  orderedAt: string | null;
}

export type OrderGrade =
  | { outcome: "full"; order: SpokenOrder }
  | { outcome: "progress_only"; order: SpokenOrder }
  | { outcome: "need_suffix"; message: string }
  | { outcome: "no_match"; message: string };

const NEED_SUFFIX = "请再补充洗衣单号的后 4 位。";
const NO_MATCH = "没有匹配到订单，请核对洗衣单号或手机号。";

/** 在模糊结果里再做精确过滤。洗衣单号必须全等，手机号必须全等，避免把标题里的数字当成单号。 */
export function filterLaundryOrders(rows: YlLaundryOrderRow[], lookup: OrderLookup): YlLaundryOrderRow[] {
  if (lookup.key === "laundry_order_no") {
    const expected = lookup.orderNo.trim();
    if (!expected) return [];
    return rows.filter((row) => (row.orderNo ?? "").trim() === expected);
  }

  const phone = normalizePhone(lookup.phone);
  if (!phone) return [];
  const byPhone = rows.filter((row) => normalizePhone(row.contactPhone ?? "") === phone);
  if (lookup.key === "phone") return byPhone;

  const suffix = lookup.orderNoSuffix.trim();
  if (!/^\d{4}$/.test(suffix)) return [];
  return byPhone.filter((row) => (row.orderNo ?? "").trim().endsWith(suffix));
}

/**
 * 命中多条时不挑选、不列举。
 * 仅手机号且只有一条时，不返回金额和完整单号。
 */
export function gradeLaundryOrders(rows: YlLaundryOrderRow[], lookup: OrderLookup): OrderGrade {
  const matched = filterLaundryOrders(rows, lookup);
  if (matched.length === 0) {
    return { outcome: "no_match", message: NO_MATCH };
  }
  if (matched.length > 1) {
    if (lookup.key === "phone") {
      return { outcome: "need_suffix", message: NEED_SUFFIX };
    }
    return { outcome: "no_match", message: NO_MATCH };
  }

  const order = toSpokenOrder(matched[0]);
  if (lookup.key === "phone") {
    return {
      outcome: "progress_only",
      order: { ...order, orderNo: null, amount: null, amountKind: null, storeName: null, storeId: null },
    };
  }
  return { outcome: "full", order };
}

/** 收成可对客户说的字段。实付优先，没有实付才用订单金额，并标明是哪一种。 */
function toSpokenOrder(row: YlLaundryOrderRow): SpokenOrder {
  const paid = present(row.payBalance);
  const listed = present(row.orderBalance);
  return {
    id: row.id ?? "",
    orderNo: row.orderNo?.trim() || null,
    statusName: row.orderStatusName?.trim() || "状态未知",
    amount: paid ?? listed,
    amountKind: paid ? "paid" : listed ? "order" : null,
    storeId: row.storeId ?? null,
    storeName: row.storeName ?? null,
    clothingCount: typeof row.clothingNum === "number" ? row.clothingNum : null,
    maskedPhone: row.contactPhone ? maskTail(row.contactPhone) : null,
    // 列表偶发带 createTime，也不能当成已核对的详情；等拉详情再填。
    orderedAt: null,
  };
}

/** 唯一命中后用详情补下单时间；其它可说字段仍以列表精确过滤结果为准。 */
export function applyOrderDetail(order: SpokenOrder, detail: YlLaundryOrderRow): SpokenOrder {
  const orderedAt = present(detail.createTime);
  if (!orderedAt) return order;
  return { ...order, orderedAt };
}

/** 空金额不当成 0，避免把没返回的价格说成免费。 */
function present(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}

/** 去掉 +86 再比，避免同一号码一种带国家码、一种不带就对不上。 */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("86") && digits.length === 13) return digits.slice(2);
  return digits;
}

/** 订单结果里的手机号只留头尾，完整号码不进入客服可见字段。 */
function maskTail(raw: string): string {
  const digits = normalizePhone(raw);
  if (digits.length < 7) return "****";
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}
