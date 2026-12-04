/**
 * 一轮建议。这一阶段不创建出站，也不调用模型。
 * 价格和洗护时效没有结构化依据时转人工。问候可以用固定短句，仍然只是建议。
 */
import { DEFAULT_HANDOVER_WORDS, handoverWordsMatch } from "./handover-words";

export type TurnPlan =
  | { status: "skipped"; reason: string; suggestionText: null }
  | { status: "handover"; reason: string; suggestionText: string }
  | { status: "suggestion"; reason: string; suggestionText: string };

const PRICE_ASK = /多少钱|价格|怎么收费|费用|几元|免费|收费/;
const SLA_ASK = /几天|多久|什么时候|洗护周期|时效|能好|洗完/;
const GREETING = /^(在吗|你好|您好|在的|嗨)[？?！!\s]*$/;

/** 根据已经入库的顾客原文决定建议或转人工。modelReply 只有配置了模型才会传入。 */
export function planCustomerTurn(input: {
  serviceMode: string;
  customerText: string;
  modelConfigured: boolean;
  modelReply?: string | null;
  hasStructuredPrice: boolean;
  hasStructuredSla: boolean;
  /** 不传就用内置词表。调用方应传入已发布版本，草稿不能传进来。 */
  handoverWords?: string[];
}): TurnPlan {
  if (input.serviceMode !== "ai") {
    return { status: "skipped", reason: "not_ai", suggestionText: null };
  }
  const text = input.customerText.trim();
  if (!text) return { status: "skipped", reason: "empty", suggestionText: null };
  if (handoverWordsMatch(text, input.handoverWords ?? DEFAULT_HANDOVER_WORDS)) {
    return { status: "handover", reason: "rule_handover", suggestionText: "这句话需要人工处理。系统没有生成要发给顾客的内容。" };
  }
  if (PRICE_ASK.test(text) && !input.hasStructuredPrice) {
    return { status: "handover", reason: "needs_price_table", suggestionText: "问到价格或是否收费，还没有结构化价格表。请人工确认后再回复。" };
  }
  if (SLA_ASK.test(text) && !input.hasStructuredSla) {
    return { status: "handover", reason: "needs_sla_table", suggestionText: "问到洗护时效，还没有结构化时效表。请人工确认后再回复。" };
  }
  if (GREETING.test(text)) {
    return { status: "suggestion", reason: "greeting", suggestionText: "在的，请问有什么可以帮您？" };
  }
  if (!input.modelConfigured || !input.modelReply?.trim()) {
    return { status: "handover", reason: "model_unconfigured", suggestionText: "模型还没配置，请人工回复。系统没有向顾客发送任何内容。" };
  }
  const guarded = guardModelReply(input.modelReply, input);
  if (!guarded.ok) {
    return { status: "handover", reason: guarded.reason, suggestionText: "模型草稿没有通过审核，请人工回复。系统没有发送这句草稿。" };
  }
  return { status: "suggestion", reason: "model", suggestionText: guarded.text };
}

/**
 * 对客文案去掉渠道平台名。经营宝/来客会拦「美团」「抖音」等词，发出去会提交失败。
 */
export function scrubPlatformNames(text: string): string {
  return text
    .replace(/美团或抖音|抖音或美团|美团\/抖音|抖音\/美团|美团、抖音|抖音、美团|美团和抖音|抖音和美团/g, "线上渠道")
    .replace(/美团点评|大众点评/g, "线上渠道")
    .replace(/美团|抖音|点评/g, "线上渠道")
    .replace(/Meituan|Douyin|TikTok/gi, "线上渠道");
}

/** 审核是确定代码。没有结构化依据时，草稿里不能出现金额或天数。平台名先擦掉再审。 */
export function guardModelReply(
  reply: string,
  evidence: { hasStructuredPrice: boolean; hasStructuredSla: boolean },
): { ok: true; text: string } | { ok: false; reason: string } {
  const text = scrubPlatformNames(reply).trim();
  if (!text || text.length > 500) return { ok: false, reason: "guard_length" };
  if (/美团|抖音|点评|Meituan|Douyin/i.test(text)) return { ok: false, reason: "guard_platform" };
  if (/退款|赔偿|补偿|改价|免费/.test(text) && !evidence.hasStructuredPrice) {
    return { ok: false, reason: "guard_promise" };
  }
  if (/\d+\s*元/.test(text) && !evidence.hasStructuredPrice) return { ok: false, reason: "guard_price" };
  if (/\d+\s*天/.test(text) && !evidence.hasStructuredSla) return { ok: false, reason: "guard_sla" };
  return { ok: true, text };
}
