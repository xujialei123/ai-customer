/** 管理端展示用中文标签。接口仍传英文码；未知值原样回退。 */

export type ConfigMeta = { name: string; hint: string };

/** 业务配置键：中文名 + 说明（值仍按 JSON 编辑）。 */
export const CONFIG_META: Record<string, ConfigMeta> = {
  "rpa.poll_interval_ms": {
    name: "边端轮询间隔",
    hint: "边端向云端拉取任务的间隔，单位毫秒。过小会增加负载，过大则发送变慢。",
  },
  "takeover.claim_timeout_minutes": {
    name: "接管认领超时",
    hint: "待接管会话超过该分钟数后升级催办（不会自动抢走会话）。",
  },
  "knowledge.retrieve_top_k": {
    name: "知识检索条数",
    hint: "每次回答从前检索返回的知识片段上限。",
  },
  "work.hours": {
    name: "工作时段",
    hint: "JSON：start/end 为 HH:mm，timezone 为 IANA 时区（如 Asia/Shanghai）。",
  },
  "retention.days": {
    name: "数据保留天数",
    hint: "会话等相关数据保留天数，到期按策略清理。",
  },
  "shadow.accuracy_gate": {
    name: "影子准确率门槛",
    hint: "0～1 小数。影子评估低于该值时提示，不自动开闸发送。",
  },
};

export function configMeta(key: string): ConfigMeta {
  return CONFIG_META[key] ?? { name: key, hint: "自定义或未收录说明的配置项。" };
}

function pick(map: Record<string, string>, value: string | null | undefined): string {
  if (value == null || value === "") return "—";
  return map[value] ?? value;
}

/** 有中文时显示「中文（code）」，方便对照接口字段。 */
export function withCode(map: Record<string, string>, value: string | null | undefined): string {
  if (value == null || value === "") return "—";
  const zh = map[value];
  return zh ? `${zh}（${value}）` : value;
}

export const PLATFORM: Record<string, string> = {
  meituan: "美团",
  douyin: "抖音",
  unknown: "未知平台",
};

export const SERVICE_MODE: Record<string, string> = {
  ai: "AI",
  human: "人工",
  pending_human: "待接管",
  skipped: "不处理",
};

export const IDENTITY_STATUS: Record<string, string> = {
  confirmed: "已确认",
  weak: "弱身份",
  nickname_only: "仅昵称",
  unconfirmed: "未确认",
  pending: "待确认",
};

export const LIFECYCLE: Record<string, string> = {
  open: "进行中",
  closed: "已结束",
};

export const REOPEN_POLICY: Record<string, string> = {
  resolved: "已解决",
  unresolved: "未解决",
  continue: "可续聊",
  new_thread: "新开会话",
};

export const MESSAGE_DIRECTION: Record<string, string> = {
  in: "入站",
  out: "出站",
};

export const SENDER_TYPE: Record<string, string> = {
  customer: "客户",
  human: "客服",
  ai: "AI",
  system_template: "系统",
  platform_system: "平台页面发出",
};

export const DELIVERY_STATUS: Record<string, string> = {
  sent: "已在平台确认",
  pending: "待发送",
  claiming: "待发送",
  unknown: "未能确认",
  claim_failed: "未确认到气泡",
  failed: "失败",
};

export const ENTITY_STATUS: Record<string, string> = {
  active: "启用",
  disabled: "停用",
  blocked: "已拉黑",
  closed: "已停用",
  draft: "草稿",
  published: "已发布",
  retired: "已退回",
  pending: "待处理",
  online: "在线",
  offline: "离线",
  open: "未关闭",
  acknowledged: "已接手",
  resolved: "已关闭",
  waiting: "等待中",
  claimed: "已认领",
  cancelled: "已取消",
  done: "已完成",
  failed: "失败",
  sent: "已发送",
  unsent: "未发送",
  cooldown: "冷却中",
  duplicate: "重复跳过",
  completed: "已完成",
  running: "进行中",
  paused: "已暂停",
  risk_hold: "风控暂停",
  ok: "正常",
  warn: "警告",
  critical: "严重",
  degraded: "降级",
  healthy: "健康",
  down: "不可用",
  unknown: "未知",
  enabled: "已开启",
};

/** Prompt / 知识等「草稿→发布」生命周期（active 表示已发布，不是账号启用）。 */
export const PUBLISH_STATUS: Record<string, string> = {
  draft: "草稿",
  active: "已发布",
  published: "已发布",
  retired: "已退回",
  superseded: "已替换",
};

export const MODEL_PURPOSE: Record<string, string> = {
  generator: "生成（聊天回复）",
  embedding: "嵌入（向量检索）",
  planner: "规划（意图/风险）",
  rerank: "重排",
  summary: "摘要",
  vision: "识图",
  daily_report_comment: "日报评论",
};

export const AI_RUN_STATUS: Record<string, string> = {
  suggestion: "建议",
  handover: "转人工",
  skipped: "跳过",
  failed: "失败",
};

export const AI_RUN_REASON: Record<string, string> = {
  knowledge_hit: "知识库命中",
  knowledge_miss: "知识库未命中",
  knowledge_insufficient: "知识依据不足",
  rule_template: "规则模板",
  rule_handover: "命中转人工规则",
  planner_risk_handover: "规划判定需人工",
  planner_invalid: "规划解析失败",
  model_unconfigured: "模型未配置",
  model_call_failed: "模型调用失败",
  model_timeout: "模型超时",
  model_error: "模型错误",
  model_unavailable: "模型不可用",
  already_reviewed: "本轮已处理过",
  order_need_slot: "查单缺信息",
  order_identity_unconfirmed: "身份未确认，不能自动查单",
  order_unconfigured: "订单接口未配置",
  order_lookup_failed: "查单失败",
  ai_auto_order_lookup: "自动查单",
  vision_unconfigured: "识图未配置",
  vision_failed: "识图失败",
  opaque_image: "图片无法解读",
  needs_price_table: "缺价格表",
  needs_sla_table: "缺时效表",
  parroting_human: "疑似复读人工",
  chitchat: "闲聊",
  explicit_human: "明确要求人工",
  red_line: "红线拦截",
  guard_fail: "草稿未过审",
};

export const TAKEOVER_REASON: Record<string, string> = {
  explicit_human: "明确要求人工",
  ai_unknown: "AI 无法确认",
  ai_failed: "AI 失败",
  customer_blocked: "客户已拉黑",
  agent_resolved: "客服已解决",
  agent_unresolved: "客服未解决",
  identity_unconfirmed: "身份未确认",
  order_issue: "查单相关",
  risk: "风险拦截",
};

export const AUDIT_ACTION: Record<string, string> = {
  "auth.login": "登录",
  "auth.logout": "登出",
  "auth.login_failed": "登录失败",
  "config.update": "更新业务配置",
  "ai_reply_policy.update": "更新自动回复策略",
  "wecom.update": "更新值班群 Webhook",
  "wecom.clear": "清除值班群品牌配置",
  "wecom.test": "测试值班群连通",
  "rpa.enrollment": "边端注册",
  "rpa.disable": "停用边端",
  "rules.draft": "保存规则草稿",
  "rules.publish": "发布规则",
  "knowledge.draft.create": "新建知识草稿",
  "knowledge.draft.update": "更新知识草稿",
  "knowledge.publish": "发布知识",
  "knowledge.unpublish": "下架知识",
  "prompt.draft.create": "新建 Prompt 草稿",
  "prompt.publish": "发布 Prompt",
  "handover_words.draft": "保存转人工词草稿",
  "handover_words.publish": "发布转人工词",
  "order.search": "查询订单",
  "agent.update": "更新客服设置",
  "report.export": "导出报表",
  "report.rebuild": "重算报表",
  "user.create": "创建用户",
  "user.update": "更新用户",
  "channel.create": "登记平台账号",
  "channel.pause": "暂停账号自动化",
  "channel.resume": "恢复账号自动化",
  "channel.recover": "风控恢复账号",
};

export const AUDIT_OBJECT: Record<string, string> = {
  system_config: "业务配置",
  user: "用户",
  edge_worker: "边端",
  knowledge_doc: "知识文档",
  prompt_version: "Prompt 版本",
  rule_bundle: "规则包",
  handover_words: "转人工词",
  platform_account: "平台账号",
  ai_reply_policy: "自动回复策略",
  wecom_setting: "值班群配置",
  conversation: "会话",
  customer: "客户",
  report: "报表",
  agent: "客服",
  selector_pack: "选择器包",
};

export const PERMISSION: Record<string, string> = {
  "user.read": "查看用户和角色",
  "user.write": "创建用户、调整角色和状态",
  "audit.read": "查看审计",
  "config.read": "查看非密钥配置",
  "config.write": "修改非密钥配置",
  "store.read": "查看门店和业务人员",
  "store.write": "维护门店和业务人员",
  "channel.read": "查看平台账号",
  "channel.write": "登记平台账号",
  "channel.operate": "暂停账号自动化",
  "rpa.read": "查看边端和任务",
  "rpa.write": "签发边端注册令牌、停用边端",
  "rpa.operate": "取消尚未发送的边端任务",
  "rpa.account.recover": "从风控暂停恢复账号",
  "product.read": "查看商品映射",
  "product.write": "新建商品映射草稿",
  "product.approve": "审核商品映射",
  "customer.read": "查看客户",
  "customer.phone.reveal": "查看完整手机号",
  "customer.note": "给客户写备注",
  "customer.tag": "给客户打标签",
  "customer.block": "拉黑客户",
  "customer.merge": "合并或撤销客户身份",
  "conversation.read": "查看会话",
  "conversation.reply": "在工作台回复",
  "conversation.close": "结束会话",
  "order.read": "查询订单",
  "knowledge.read": "查看知识库",
  "knowledge.write": "编辑知识草稿",
  "knowledge.publish": "发布知识",
  "prompt.read": "查看 Prompt",
  "prompt.write": "新建 Prompt 草稿",
  "prompt.publish": "发布 Prompt",
  "ai.read": "查看 AI 运行记录",
  "ai.config": "配置模型供应商",
  "agent.read": "查看客服与团队",
  "agent.write": "调整客服最大并发",
  "report.read": "查看报表",
  "report.export": "导出报表",
  "report.rebuild": "重算报表",
  "rule.read": "查看规则",
  "rule.write": "保存规则草稿",
  "rule.publish": "发布规则",
  "monitor.read": "查看监控",
  "incident.read": "查看异常单",
  "incident.write": "处理异常单",
};

export const ROLE_CODE: Record<string, string> = {
  super_admin: "超级管理员",
  system_admin: "系统管理员",
  supervisor: "主管",
  agent: "客服",
  knowledge_admin: "知识管理员",
  operator: "运营",
  report_viewer: "报表只读",
};

export const AUTOMATION_STATUS: Record<string, string> = {
  active: "运行中",
  paused: "已暂停",
  risk_hold: "风控暂停",
};

export const WORKER_ROLE: Record<string, string> = {
  active: "主用",
  standby: "冷备",
};

export const KEY_SOURCE: Record<string, string> = {
  platform_uid: "平台用户 ID",
  nickname: "昵称",
  conversation_key: "会话键",
  manual: "人工确认",
};

export const RECORDING_STATUS: Record<string, string> = {
  draft: "草稿",
  published: "已发布",
  retired: "已退回",
  capturing: "采集中",
  ready: "可生成",
  cancelled: "已取消",
  completed: "已完成",
};

export function platformLabel(v: string | null | undefined): string {
  return pick(PLATFORM, v);
}
export function serviceModeLabel(v: string | null | undefined): string {
  return pick(SERVICE_MODE, v);
}
export function identityLabel(v: string | null | undefined): string {
  return pick(IDENTITY_STATUS, v);
}
export function lifecycleLabel(v: string | null | undefined): string {
  return pick(LIFECYCLE, v);
}
export function reopenPolicyLabel(v: string | null | undefined): string {
  return pick(REOPEN_POLICY, v);
}
export function directionLabel(v: string | null | undefined): string {
  return pick(MESSAGE_DIRECTION, v);
}
export function senderLabel(v: string | null | undefined): string {
  return pick(SENDER_TYPE, v);
}
export function deliveryLabel(v: string | null | undefined): string {
  return pick(DELIVERY_STATUS, v);
}
export function statusLabel(v: string | null | undefined): string {
  return pick(ENTITY_STATUS, v);
}
export function publishStatusLabel(v: string | null | undefined): string {
  return pick(PUBLISH_STATUS, v);
}
export function purposeLabel(v: string | null | undefined): string {
  return pick(MODEL_PURPOSE, v);
}
export function aiRunStatusLabel(v: string | null | undefined): string {
  return pick(AI_RUN_STATUS, v);
}
export function aiRunReasonLabel(v: string | null | undefined): string {
  if (v == null || v === "") return "—";
  if (AI_RUN_REASON[v]) return AI_RUN_REASON[v];
  if (v.startsWith("guard_")) return "草稿未过审";
  if (v.startsWith("order_")) return "查单相关";
  if (v.startsWith("rule_")) return "规则触发";
  return v;
}
export function takeoverReasonLabel(v: string | null | undefined): string {
  return pick(TAKEOVER_REASON, v);
}
export function auditActionLabel(v: string | null | undefined): string {
  return withCode(AUDIT_ACTION, v);
}
export function auditObjectLabel(v: string | null | undefined): string {
  return withCode(AUDIT_OBJECT, v);
}
export function permissionLabel(v: string | null | undefined): string {
  return pick(PERMISSION, v);
}
export function roleCodeLabel(v: string | null | undefined): string {
  return withCode(ROLE_CODE, v);
}
export function automationLabel(v: string | null | undefined): string {
  return pick(AUTOMATION_STATUS, v);
}
export function workerRoleLabel(v: string | null | undefined): string {
  return pick(WORKER_ROLE, v);
}
export function keySourceLabel(v: string | null | undefined): string {
  return pick(KEY_SOURCE, v);
}
export function recordingStatusLabel(v: string | null | undefined): string {
  return pick(RECORDING_STATUS, v);
}
