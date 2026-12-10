/**
 * 一轮建议。先判断闲聊还是咨询：
 * - 闲聊 / 问候：不转人工，短回即可
 * - 咨询：先知识库；没命中或模型自认不够 → 转人工
 * - 明确要人工 / 发布转人工词 / 退款改单红线 → 转人工
 */
import { DEFAULT_HANDOVER_WORDS, handoverWordsMatch } from "./handover-words";

export type TurnPlan =
  | { status: "skipped"; reason: string; suggestionText: null }
  | { status: "handover"; reason: string; suggestionText: string }
  | { status: "suggestion"; reason: string; suggestionText: string };

export type CustomerIntent = "chitchat" | "consultation" | "handover";
/** @deprecated 同 CustomerIntent，兼容旧导出名 */
export type UtteranceKind = CustomerIntent;

const PRICE_ASK = /多少钱|价格|怎么收费|费用|几元|免费|收费/;
const SLA_ASK = /几天|多久|什么时候|洗护周期|时效|能好|洗完|送回/;
const SERVICE_ASK =
  /上门|取送|取件|预约|下单|怎么洗|能不能洗|可否洗|会不会|污渍|褪色|缩水|熨烫|干洗|水洗|团购|优惠券|核销|门店|地址|网点|服务范围|覆盖|营业|几点|订单|进度|物流|快递|投诉|售后|破损|丢失/;
const GREETING = /^(在吗|你好|您好|在的|嗨|哈喽|嗨喽|hello|hi)[？?！!\s]*$/i;
/** 短闲聊：催促、语气词、跟骂、应答，不当咨询。 */
const CHITCHAT =
  /^(干嘛呢|干啥呢|干嘛|做什么|在干嘛|人呢|呢|啊|哦|噢|嗯+|额+|呃+|哈哈+|呵呵+|嘿+|诶|唉|无语了?|服了|好吧|好的|好|行|嗯嗯|哦哦|知道了|收到|谢谢|谢谢你|拜拜|再见|？+|\?+|。+|！+|!+)$/i;
/**
 * 结束语 / 打发客服：常见口语，不是业务咨询。
 * 例：「好的好的你下去吧」「没事了」「不用了谢谢」。
 */
const CLOSING =
  /(你下去吧|下去吧|没事了|不用了|可以了|就这样|先这样|好的好的|行了行了|知道啦|没问题了|谢谢了|好的谢谢|不用谢谢|先不聊了|先挂了|没事谢谢)/;
const EXPLICIT_HUMAN = /转人工|人工客服|找人工|真人|不要机器人|别用自动回复/;
const MODEL_CANT = /我需要向人工同事确认后回复您|向人工同事确认|无法从(?:已发布)?知识/;
/** 通用转人工前对客确认（可被模型改写得更自然）。 */
export const CUSTOMER_CONFIRM =
  "您好，这个问题我需要向人工同事确认后回复您。";
/** 看图后的安抚 + 引导补拍；不定损，可同步转人工。 */
export const IMAGE_CARE_REPLY =
  "抱歉给您带来不便。我已收到您发来的照片，会转给同事尽快核对。为方便处理，如方便请再补拍一张清晰的水洗标或问题部位特写。";
/** 纯文字售后（洗坏/破损等）安抚；不定损不定责。 */
export const AFTERCARE_CARE_REPLY =
  "抱歉给您带来不便。我已帮您转给同事尽快核对处理，请稍等。如方便也可发一张问题部位清晰照片，便于核实。";
const IMAGE_DESC_MARK = /\[顾客图片描述\]/;
const AFTERCARE_VISUAL =
  /破损|污渍|发黄|发黑|褪色|缩水|开线|拉链|掉色|磨损|水洗标|标签|吊牌|纽扣|损坏|脏|霉|虫蛀|变形|洗碎|洗坏|弄坏|丢失|洗丢|撕破|破了|碎了/;
const CLAIM_DEMAND = /退款|赔偿|补偿|赔钱|全额退|要说法|投诉|报警|消协|媒体/;
const INTERNAL_HANDOVER_DRAFT = /系统没有(?:生成|向顾客发送|发送)/;

/** 是否像售后争议/衣损表述（可无图）。 */
export function isAftercareCustomerText(text: string): boolean {
  const t = text.trim();
  return AFTERCARE_VISUAL.test(t) || CLAIM_DEMAND.test(t);
}

/** 转人工前默认对客话术（模型失败时回退）。 */
export function handoverCareFallback(input: {
  customerText: string;
  hasImageDescription?: boolean;
}): string {
  if (input.hasImageDescription) return IMAGE_CARE_REPLY;
  if (isAftercareCustomerText(input.customerText)) return AFTERCARE_CARE_REPLY;
  return CUSTOMER_CONFIRM;
}

/** 工作台/内部说明，不能直接发给顾客。 */
export function isInternalHandoverDraft(text: string | null | undefined): boolean {
  const t = text?.trim() ?? "";
  if (!t) return true;
  return INTERNAL_HANDOVER_DRAFT.test(t);
}

export function handoverCareSystemPrompt(): string {
  return [
    "你是洗衣品牌客服。顾客这句需要转人工同事继续处理，但平台有回复时效，不能空着不回。",
    "请写两三句自然、礼貌的对客回复：先针对顾客原话给出你能确定的说明或安抚（没有依据就明确说需同事核实，不要编造金额、时效、能否洗净等结论）；再说明已转同事尽快跟进。",
    "必要时可请补充洗衣单号或清晰照片。禁止承诺退款、赔偿、改价或具体金额；禁止判定损坏责任；禁止出现「美团」「抖音」「点评」等平台名。",
    "不要说「系统」「机器人」；不要输出内部备注。",
  ].join("\n");
}

export function asksPriceOrFee(text: string): boolean {
  return PRICE_ASK.test(text.trim());
}

export function asksSla(text: string): boolean {
  return SLA_ASK.test(text.trim());
}

/** 顾客这句话算闲聊、咨询，还是明确要人工。 */
export function classifyCustomerIntent(
  text: string,
  handoverWords: string[] = DEFAULT_HANDOVER_WORDS,
): CustomerIntent {
  const trimmed = text.trim();
  if (!trimmed) return "chitchat";
  if (handoverWordsMatch(trimmed, handoverWords) || EXPLICIT_HUMAN.test(trimmed)) return "handover";
  if (GREETING.test(trimmed) || CHITCHAT.test(trimmed)) return "chitchat";
  // 结束语优先于「够长就算咨询」：避免「好的好的你下去吧」被硬转人工。
  if (
    CLOSING.test(trimmed) &&
    !PRICE_ASK.test(trimmed) &&
    !SLA_ASK.test(trimmed) &&
    !SERVICE_ASK.test(trimmed)
  ) {
    return "chitchat";
  }
  // 很短且不含业务词：多半是语气/跟聊，不当咨询硬转人工。
  if ([...trimmed].length <= 6 && !PRICE_ASK.test(trimmed) && !SLA_ASK.test(trimmed) && !SERVICE_ASK.test(trimmed)) {
    return "chitchat";
  }
  if (PRICE_ASK.test(trimmed) || SLA_ASK.test(trimmed) || SERVICE_ASK.test(trimmed)) return "consultation";
  // 其余较长句子默认当咨询，走知识库；知识没有再转人工。
  if ([...trimmed].length >= 8) return "consultation";
  return "chitchat";
}

/** 同 classifyCustomerIntent（文档/旧代码用此名）。 */
export function classifyCustomerUtterance(
  text: string,
  handoverWords: string[] = DEFAULT_HANDOVER_WORDS,
): CustomerIntent {
  return classifyCustomerIntent(text, handoverWords);
}

/** 根据已经入库的顾客原文决定建议或转人工。modelReply 只有配置了模型才会传入。 */
export function planCustomerTurn(input: {
  serviceMode: string;
  customerText: string;
  modelConfigured: boolean;
  modelReply?: string | null;
  /** 本轮知识检索是否命中已发布片段。咨询类优先靠这个，不强制查结构化价表。 */
  hasKnowledgeEvidence?: boolean;
  hasStructuredPrice?: boolean;
  hasStructuredSla?: boolean;
  /** 不传就用内置词表。调用方应传入已发布版本，草稿不能传进来。 */
  handoverWords?: string[];
  /**
   * 规划模型已判定的意图。闲聊时优先采用，避免正则把结束语当成咨询后 knowledge_miss。
   * 明确 handover 仍以词表/红线为准，不能被规划器压过。
   */
  intentOverride?: CustomerIntent | null;
  /** 本轮已对顾客图片做过视觉描述（文案里通常带 [顾客图片描述]）。 */
  hasImageDescription?: boolean;
}): TurnPlan {
  if (input.serviceMode !== "ai" && input.serviceMode !== "pending_human") {
    return { status: "skipped", reason: "not_ai", suggestionText: null };
  }
  const text = input.customerText.trim();
  if (!text) return { status: "skipped", reason: "empty", suggestionText: null };

  const words = input.handoverWords ?? DEFAULT_HANDOVER_WORDS;
  const classified = classifyCustomerIntent(text, words);
  // pending_human 仍可答（自动发送开着时继续出站）；人工已 claim 的 human 模式才整段跳过。
  const intent =
    classified === "handover"
      ? "handover"
      : input.intentOverride === "chitchat" || input.intentOverride === "consultation"
        ? input.intentOverride
        : classified;
  const hasKnowledge = Boolean(input.hasKnowledgeEvidence);
  const imageTurn = Boolean(input.hasImageDescription) || IMAGE_DESC_MARK.test(text);

  if (intent === "handover") {
    return {
      status: "handover",
      reason: "rule_handover",
      suggestionText: handoverCareFallback({
        customerText: text,
        hasImageDescription: imageTurn,
      }),
    };
  }

  // 售后衣损/退赔表述（含纯文字）：先安抚，再转人工；AI 不定责。
  if (isAftercareCustomerText(text) || (imageTurn && (AFTERCARE_VISUAL.test(text) || CLAIM_DEMAND.test(text)))) {
    if (input.modelConfigured && input.modelReply?.trim()) {
      const reply = scrubPlatformNames(input.modelReply).trim();
      if (reply && reply.length <= 500 && !/退款|赔偿|补偿|改价|\d+\s*元/.test(reply)) {
        return { status: "handover", reason: "image_aftercare", suggestionText: reply };
      }
    }
    return {
      status: "handover",
      reason: "image_aftercare",
      suggestionText: handoverCareFallback({
        customerText: text,
        hasImageDescription: imageTurn,
      }),
    };
  }

  if (intent === "chitchat") {
    if (GREETING.test(text)) {
      return { status: "suggestion", reason: "greeting", suggestionText: "在的，请问有什么可以帮您？" };
    }
    // 闲聊/结束语：有模型用模型；模型误说「转人工确认」时仍短回，不建接管。
    if (input.modelConfigured && input.modelReply?.trim()) {
      const reply = scrubPlatformNames(input.modelReply).trim();
      if (MODEL_CANT.test(reply)) {
        return {
          status: "suggestion",
          reason: "chitchat",
          suggestionText: CLOSING.test(text) ? "好的，有需要再找我。" : "在的，您说，我听着呢。",
        };
      }
      if (reply && reply.length <= 500 && !/退款|赔偿|补偿|改价/.test(reply)) {
        return { status: "suggestion", reason: "chitchat", suggestionText: reply };
      }
    }
    return {
      status: "suggestion",
      reason: "chitchat",
      suggestionText: CLOSING.test(text) ? "好的，有需要再找我。" : "在的，您说，我听着呢。",
    };
  }

  // —— 以下是咨询 ——
  if (!hasKnowledge && !input.hasStructuredPrice && !input.hasStructuredSla) {
    return {
      status: "handover",
      reason: "knowledge_miss",
      // 对客可发；同时会建待接管并推企微。
      suggestionText: CUSTOMER_CONFIRM,
    };
  }

  if (!input.modelConfigured || !input.modelReply?.trim()) {
    return {
      status: "handover",
      reason: "model_unconfigured",
      suggestionText: CUSTOMER_CONFIRM,
    };
  }

  const reply = scrubPlatformNames(input.modelReply).trim();
  if (MODEL_CANT.test(reply)) {
    return {
      status: "handover",
      reason: "knowledge_insufficient",
      suggestionText: reply || CUSTOMER_CONFIRM,
    };
  }

  const guarded = guardModelReply(reply, {
    hasStructuredPrice: Boolean(input.hasStructuredPrice),
    hasStructuredSla: Boolean(input.hasStructuredSla),
    hasKnowledgeEvidence: hasKnowledge,
  });
  if (!guarded.ok) {
    return {
      status: "handover",
      reason: guarded.reason,
      suggestionText: CUSTOMER_CONFIRM,
    };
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

/**
 * 审核是确定代码。
 * 有结构化表或本轮知识命中时，允许出现金额/天数/免费等表述；否则拦截，避免瞎编。
 * 退款、赔偿、改价承诺仍默认拦截（除非有结构化价格依据）。
 */
export function guardModelReply(
  reply: string,
  evidence: {
    hasStructuredPrice: boolean;
    hasStructuredSla: boolean;
    hasKnowledgeEvidence?: boolean;
  },
): { ok: true; text: string } | { ok: false; reason: string } {
  const text = scrubPlatformNames(reply).trim();
  if (!text || text.length > 500) return { ok: false, reason: "guard_length" };
  if (/美团|抖音|点评|Meituan|Douyin/i.test(text)) return { ok: false, reason: "guard_platform" };

  const priceOk = evidence.hasStructuredPrice || Boolean(evidence.hasKnowledgeEvidence);
  const slaOk = evidence.hasStructuredSla || Boolean(evidence.hasKnowledgeEvidence);

  if (/退款|赔偿|补偿|改价/.test(text) && !evidence.hasStructuredPrice) {
    return { ok: false, reason: "guard_promise" };
  }
  if (/免费/.test(text) && !priceOk) return { ok: false, reason: "guard_promise" };
  if (/\d+\s*元/.test(text) && !priceOk) return { ok: false, reason: "guard_price" };
  if (/\d+\s*天/.test(text) && !slaOk) return { ok: false, reason: "guard_sla" };
  return { ok: true, text };
}
