/**
 * 规划调用：模型只出 JSON，运行时再决定调订单或知识。
 * 不让模型直接选工具名或编造进度金额。
 */
import type { OrderLookup } from "./order-query";

export type PlannerRisk = "none" | "handover";

export interface PlannerOrderSlots {
  order_no?: string | null;
  phone?: string | null;
  order_no_suffix?: string | null;
}

export interface PlannerResult {
  intent: string;
  emotion: string;
  risk: PlannerRisk;
  need_knowledge: boolean;
  need_order: boolean;
  order_slots: PlannerOrderSlots;
  reply_draft_if_no_tool: string | null;
}

/** 内置规划 system。管理端可发布 purpose=planner 的 Prompt 覆盖。 */
export function defaultPlannerSystemPrompt(): string {
  return [
    "你是洗衣品牌统一客服的规划器。只输出一个 JSON 对象，不要解释，不要 Markdown。",
    "字段：intent(string)、emotion(string)、risk(none|handover)、need_knowledge(boolean)、need_order(boolean)、order_slots({order_no,phone,order_no_suffix})、reply_draft_if_no_tool(string|null)。",
    "规则：",
    "- 顾客要查进度/订单/单号（如「查一下zd12345」）→ need_order=true，把单号或手机号填进 order_slots；不要编造进度或金额。",
    "- 价格、时效、取送、服务范围等政策咨询 → need_knowledge=true。",
    "- 问候、短闲聊、结束语/打发（如「好的好的」「你下去吧」「没事了」「不用了」）→ need_order=false、need_knowledge=false，risk=none；reply_draft_if_no_tool 可写一句简短应答。",
    "- 明确要人工、投诉、退款、赔偿、改价 → risk=handover，且 need_order/need_knowledge 都为 false。",
    "- 不要把结束语、应答当成政策咨询；没有业务问题就不要 need_knowledge=true。",
    "- 槽位不够时 order_slots 缺字段即可，reply_draft_if_no_tool 可写一句追问；有槽位时 reply_draft_if_no_tool 置 null。",
    "- 对客草稿禁止出现「美团」「抖音」「点评」等平台名。",
  ].join("\n");
}

/** 剥代码块后解析规划 JSON；非法返回 null。 */
export function parsePlannerOutput(text: string): PlannerResult | null {
  const raw = stripJsonFence(text).trim();
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const matched = raw.match(/\{[\s\S]*\}/);
    if (!matched) return null;
    try {
      parsed = JSON.parse(matched[0]);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  const risk = row.risk === "handover" ? "handover" : row.risk === "none" ? "none" : null;
  if (!risk) return null;
  if (typeof row.need_knowledge !== "boolean" || typeof row.need_order !== "boolean") return null;
  const slotsRaw = row.order_slots;
  const slots: PlannerOrderSlots =
    slotsRaw && typeof slotsRaw === "object" && !Array.isArray(slotsRaw)
      ? {
          order_no: readOptionalString((slotsRaw as Record<string, unknown>).order_no),
          phone: readOptionalString((slotsRaw as Record<string, unknown>).phone),
          order_no_suffix: readOptionalString((slotsRaw as Record<string, unknown>).order_no_suffix),
        }
      : {};
  return {
    intent: typeof row.intent === "string" && row.intent.trim() ? row.intent.trim().slice(0, 80) : "unknown",
    emotion: typeof row.emotion === "string" && row.emotion.trim() ? row.emotion.trim().slice(0, 40) : "neutral",
    risk,
    need_knowledge: row.need_knowledge,
    need_order: row.need_order,
    order_slots: slots,
    reply_draft_if_no_tool:
      typeof row.reply_draft_if_no_tool === "string" && row.reply_draft_if_no_tool.trim()
        ? row.reply_draft_if_no_tool.trim().slice(0, 500)
        : null,
  };
}

/** 规划槽位转查单 lookup。单号优先，其次手机+后四位，最后仅手机。 */
export function lookupFromPlannerSlots(slots: PlannerOrderSlots | null | undefined): OrderLookup | null {
  if (!slots) return null;
  const orderNo = normalizeToken(slots.order_no);
  if (orderNo && orderNo.length >= 4) return { key: "laundry_order_no", orderNo };
  const phone = normalizeToken(slots.phone);
  const suffix = normalizeToken(slots.order_no_suffix);
  if (phone && /^1[3-9]\d{9}$/.test(phone) && suffix && /^\d{4}$/.test(suffix)) {
    return { key: "phone_and_suffix", phone, orderNoSuffix: suffix };
  }
  if (phone && /^1[3-9]\d{9}$/.test(phone)) return { key: "phone", phone };
  return null;
}

/**
 * 合并正则抽取与规划槽位。
 * 正则命中的标准单号/手机优先；否则用规划槽位（覆盖「查一下zd12345」这类）。
 */
export function mergeOrderLookup(
  regexLookup: OrderLookup | null | undefined,
  plannerSlots: PlannerOrderSlots | null | undefined,
): OrderLookup | null {
  if (regexLookup) return regexLookup;
  return lookupFromPlannerSlots(plannerSlots);
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 64) : null;
}

function normalizeToken(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.normalize("NFKC").trim();
  return trimmed ? trimmed : null;
}
