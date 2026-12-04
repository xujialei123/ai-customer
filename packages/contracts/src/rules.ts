/**
 * 第一期规则：有序 JSON，动作不能执行任意代码。
 * handover 一旦命中就停止后续自动回复类动作。
 */

export type RuleCondition = {
  field: "message.text" | "message.type" | "platform" | "customer.status" | "account.status";
  op: "contains_any" | "eq" | "in";
  value: string | string[];
};

export type RuleAction =
  | { action: "handover"; reason: string }
  | { action: "add_tag"; tag: string }
  | { action: "set_priority"; priority: number }
  | { action: "use_template"; template_id: string }
  | { action: "skip_ai" }
  | { action: "notify"; channel: "wecom"; reason: string };

export interface RuleDefinition {
  id: string;
  priority: number;
  enabled: boolean;
  when: { all?: RuleCondition[]; any?: RuleCondition[] };
  then: RuleAction[];
}

export interface RuleContext {
  text: string;
  messageType: string;
  platform: string;
  customerStatus: string;
  accountStatus: string;
}

export interface RuleHit {
  ruleId: string;
  actions: RuleAction[];
  stopAutoReply: boolean;
}

const AUTO_REPLY_ACTIONS = new Set(["handover", "skip_ai", "use_template"]);

/** 发布前固定回归：赔偿必须转人工，多少钱和几天不能只靠这套规则转人工。 */
export function rulePublishErrors(document: { rules?: RuleDefinition[] }): string[] {
  const rules = Array.isArray(document.rules) ? document.rules : [];
  const errors: string[] = [];
  const compensation = applyRules(rules, {
    text: "我要赔偿",
    messageType: "text",
    platform: "meituan",
    customerStatus: "active",
    accountStatus: "active",
  });
  if (!compensation.some((hit) => hit.actions.some((action) => action.action === "handover"))) {
    errors.push("「我要赔偿」必须命中转人工");
  }
  const price = applyRules(rules, {
    text: "多少钱",
    messageType: "text",
    platform: "meituan",
    customerStatus: "active",
    accountStatus: "active",
  });
  if (price.some((hit) => hit.actions.some((action) => action.action === "handover"))) {
    errors.push("「多少钱」不能只靠规则转人工");
  }
  const sla = applyRules(rules, {
    text: "几天能好",
    messageType: "text",
    platform: "meituan",
    customerStatus: "active",
    accountStatus: "active",
  });
  if (sla.some((hit) => hit.actions.some((action) => action.action === "handover"))) {
    errors.push("「几天能好」不能只靠规则转人工");
  }
  return errors;
}

/** 按优先级执行。handover / skip_ai / use_template 命中后停止后续自动回复类规则。 */
export function applyRules(rules: RuleDefinition[], context: RuleContext): RuleHit[] {
  const ordered = [...rules]
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const hits: RuleHit[] = [];
  let stopAuto = false;
  for (const rule of ordered) {
    if (stopAuto && rule.then.every((action) => AUTO_REPLY_ACTIONS.has(action.action))) continue;
    if (!matchRule(rule, context)) continue;
    const stopAutoReply = rule.then.some((action) => action.action === "handover" || action.action === "skip_ai");
    hits.push({ ruleId: rule.id, actions: rule.then, stopAutoReply });
    if (stopAutoReply) stopAuto = true;
  }
  return hits;
}

function matchRule(rule: RuleDefinition, context: RuleContext): boolean {
  const all = rule.when.all ?? [];
  const any = rule.when.any ?? [];
  if (all.length === 0 && any.length === 0) return false;
  if (all.length > 0 && !all.every((item) => matchCondition(item, context))) return false;
  if (any.length > 0 && !any.some((item) => matchCondition(item, context))) return false;
  return true;
}

function matchCondition(condition: RuleCondition, context: RuleContext): boolean {
  const actual = fieldValue(condition.field, context);
  if (condition.op === "contains_any") {
    const words = Array.isArray(condition.value) ? condition.value : [condition.value];
    return words.some((word) => word && actual.includes(String(word)));
  }
  if (condition.op === "eq") return actual === String(condition.value);
  if (condition.op === "in") {
    const list = Array.isArray(condition.value) ? condition.value.map(String) : [String(condition.value)];
    return list.includes(actual);
  }
  return false;
}

function fieldValue(field: RuleCondition["field"], context: RuleContext): string {
  if (field === "message.text") return context.text;
  if (field === "message.type") return context.messageType;
  if (field === "platform") return context.platform;
  if (field === "customer.status") return context.customerStatus;
  return context.accountStatus;
}

/** 种子默认规则：赔偿类转人工，并打标签。 */
export function defaultRuleDocument(): { rules: RuleDefinition[] } {
  return {
    rules: [
      {
        id: "handover-compensation",
        priority: 10,
        enabled: true,
        when: {
          all: [{ field: "message.text", op: "contains_any", value: ["赔偿", "赔钱", "损坏", "破了", "丢了"] }],
        },
        then: [
          { action: "add_tag", tag: "投诉售后" },
          { action: "handover", reason: "compensation" },
          { action: "notify", channel: "wecom", reason: "赔偿类诉求" },
        ],
      },
    ],
  };
}

export const RULES_REFRESH_CHANNEL = "aic:rules:refresh";
