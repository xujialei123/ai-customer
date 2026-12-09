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

/**
 * 查单结果的固定回退话术（字段拼接）。
 * 对客优先走模型整理；整理失败或未过门闸时才用这段。
 */
export function spokenOrderFallbackText(grade: OrderGrade): string {
  if (grade.outcome === "full") {
    const parts = [
      grade.order.orderNo ? `洗衣单 ${grade.order.orderNo}` : "该洗衣单",
      `当前状态：${grade.order.statusName}`,
    ];
    if (grade.order.amount) {
      parts.push(
        grade.order.amountKind === "paid"
          ? `实付金额：${grade.order.amount}`
          : `订单金额：${grade.order.amount}`,
      );
    }
    if (grade.order.storeName) parts.push(`取衣门店：${grade.order.storeName}`);
    if (grade.order.orderedAt) parts.push(`下单时间：${grade.order.orderedAt}`);
    return `${parts.join("，")}。`;
  }
  if (grade.outcome === "progress_only") {
    return `当前进度：${grade.order.statusName}。如需查看完整单号和金额，请再补充洗衣单号后 4 位。`;
  }
  if (grade.outcome === "need_suffix") return grade.message;
  return grade.message;
}

/** 交给生成模型的查单事实块；禁止模型编造未出现的字段。 */
export function orderFactsForModel(grade: Extract<OrderGrade, { outcome: "full" | "progress_only" }>): string {
  const order = grade.order;
  const lines = [
    `结果类型：${grade.outcome === "full" ? "完整可说" : "仅进度（勿透露完整单号与金额）"}`,
    `状态名（须原文复述）：${order.statusName}`,
  ];
  if (order.orderNo) lines.push(`洗衣单号：${order.orderNo}`);
  if (order.amount) {
    lines.push(
      order.amountKind === "paid" ? `实付金额：${order.amount}` : `订单金额：${order.amount}`,
    );
  }
  if (order.storeName) lines.push(`取衣门店：${order.storeName}`);
  if (order.orderedAt) lines.push(`下单时间：${order.orderedAt}`);
  if (order.clothingCount != null) lines.push(`件数：${order.clothingCount}`);
  return lines.join("\n");
}

export function orderRewriteSystemPrompt(): string {
  return [
    "你是洗衣品牌客服。下面「查单事实」来自只读订单接口，是本轮唯一依据。",
    "请用自然、礼貌的一两句中文回复顾客，把事实说清楚；不要像报表一样罗列字段名。",
    "状态必须使用事实里的状态名原文，不要改成「洗好了」「可以取衣」等推断。",
    "金额、单号、门店、下单时间只能使用事实里出现的值；事实没有的字段不要提。",
    "禁止承诺退款、赔偿、改价；禁止出现「美团」「抖音」「点评」等平台名。",
    "若结果类型是仅进度：只说进度，并请顾客补充单号后 4 位；不要编造单号或金额。",
  ].join("\n");
}

/**
 * 审核模型整理后的查单回复：状态名须在文中；金额数字须能对上事实。
 */
export function guardOrderCustomerReply(
  reply: string,
  order: SpokenOrder,
): { ok: true; text: string } | { ok: false; reason: string } {
  const text = reply
    .normalize("NFKC")
    .replace(/美团|抖音|点评/g, "线上渠道")
    .trim();
  if (!text || text.length > 500) return { ok: false, reason: "guard_length" };
  if (/美团|抖音|点评|Meituan|Douyin/i.test(text)) return { ok: false, reason: "guard_platform" };
  if (/退款|赔偿|补偿|改价/.test(text)) return { ok: false, reason: "guard_promise" };
  if (!text.includes(order.statusName)) return { ok: false, reason: "guard_order_status" };

  if (order.amount) {
    const allowed = amountDigits(order.amount);
    for (const hit of text.matchAll(/(\d+(?:\.\d+)?)\s*元/g)) {
      if (amountDigits(hit[1]) !== allowed) return { ok: false, reason: "guard_order_amount" };
    }
  } else if (/\d+\s*元/.test(text)) {
    return { ok: false, reason: "guard_order_amount" };
  }

  if (!order.orderNo) {
    // 仅进度：禁止把看起来像完整单号的串说出去
    if (/\b(?:yl_[A-Za-z0-9]+|LY\d{6,})\b/i.test(text)) {
      return { ok: false, reason: "guard_order_no" };
    }
  } else if (/\b(?:yl_[A-Za-z0-9]+|LY\d{6,})\b/i.test(text)) {
    const mentioned = text.match(/\b(?:yl_[A-Za-z0-9]+|LY\d{6,})\b/gi) ?? [];
    if (mentioned.some((item) => item.toLowerCase() !== order.orderNo!.toLowerCase())) {
      return { ok: false, reason: "guard_order_no" };
    }
  }

  return { ok: true, text };
}

function amountDigits(raw: string): string {
  const match = String(raw).match(/\d+(?:\.\d+)?/);
  if (!match) return "";
  const num = Number(match[0]);
  if (!Number.isFinite(num)) return match[0];
  return String(num);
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
