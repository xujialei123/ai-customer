/**
 * 权限点是菜单和接口共用的一份名单。
 * 不另做一套菜单开关，避免页面上看得到、接口却没拦住。
 * 这里没有门店角色，也没有门店客服权限。门店只是收衣点。
 */
export const PERMISSIONS = [
  { code: "user.read", description: "查看用户和角色" },
  { code: "user.write", description: "创建用户、调整角色和状态" },
  { code: "audit.read", description: "查看审计" },
  { code: "config.read", description: "查看非密钥配置" },
  { code: "config.write", description: "修改非密钥配置" },
  { code: "store.read", description: "查看门店和业务人员" },
  { code: "store.write", description: "维护门店和业务人员。停用而不是删除" },
  { code: "channel.read", description: "查看平台账号" },
  { code: "channel.write", description: "登记平台账号。不能写入平台密码" },
  { code: "channel.operate", description: "暂停账号自动化" },
  { code: "rpa.read", description: "查看边端和任务" },
  { code: "rpa.write", description: "签发边端注册令牌、停用边端" },
  { code: "rpa.operate", description: "取消尚未发送的边端任务" },
  { code: "rpa.account.recover", description: "从风控暂停恢复账号，必须填写原因" },
  { code: "product.read", description: "查看商品映射" },
  { code: "product.write", description: "新建商品映射草稿" },
  { code: "product.approve", description: "审核商品映射。未审核的不能参与门店绑定" },
  { code: "customer.read", description: "查看客户。手机号默认脱敏" },
  { code: "customer.phone.reveal", description: "查看完整手机号并写审计" },
  { code: "customer.note", description: "给客户写备注" },
  { code: "customer.tag", description: "给客户打标签" },
  { code: "customer.block", description: "拉黑客户。之后只能人工接待" },
  { code: "customer.merge", description: "合并或撤销客户身份" },
  { code: "conversation.read", description: "查看会话" },
  { code: "conversation.reply", description: "在工作台回复当前会话" },
  { code: "conversation.close", description: "结束会话并写入重开策略" },
  { code: "order.read", description: "按洗衣单号或手机号查询订单" },
  { code: "knowledge.read", description: "查看知识库" },
  { code: "knowledge.write", description: "编辑知识草稿" },
  { code: "knowledge.publish", description: "发布知识。运行时还要校验不是草稿作者本人" },
  { code: "prompt.read", description: "查看 Prompt 版本" },
  { code: "prompt.write", description: "新建 Prompt 草稿" },
  { code: "prompt.publish", description: "发布 Prompt 版本" },
  { code: "ai.read", description: "查看 AI 运行记录" },
  { code: "ai.config", description: "配置模型供应商" },
  { code: "agent.read", description: "查看客服与团队" },
  { code: "agent.write", description: "调整客服最大并发" },
  { code: "report.read", description: "查看报表。不含消息正文" },
  { code: "report.export", description: "导出报表" },
  { code: "report.rebuild", description: "按日重算报表口径（只重放事件，不造数）" },
  { code: "rule.read", description: "查看规则版本" },
  { code: "rule.write", description: "保存规则草稿" },
  { code: "rule.publish", description: "发布规则" },
  { code: "monitor.read", description: "查看依赖和队列" },
  { code: "incident.read", description: "查看异常单" },
  { code: "incident.write", description: "处理异常单" },
] as const;

export type PermissionCode = (typeof PERMISSIONS)[number]["code"];

export const ROLE_CODES = [
  "super_admin",
  "system_admin",
  "supervisor",
  "agent",
  "knowledge_admin",
  "operator",
  "report_viewer",
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

const ALL: PermissionCode[] = PERMISSIONS.map((item) => item.code);

function except(codes: PermissionCode[]): PermissionCode[] {
  const blocked = new Set(codes);
  return ALL.filter((code) => !blocked.has(code));
}

/** 预置角色。一个用户可以有多个角色，权限取并集。 */
export const ROLE_PRESETS: { code: RoleCode; name: string; permissions: PermissionCode[] }[] = [
  { code: "super_admin", name: "超级管理员", permissions: ALL },
  {
    code: "system_admin",
    name: "系统管理员",
    permissions: except([
      "customer.phone.reveal",
      "customer.merge",
      "knowledge.publish",
      "rule.publish",
      "report.export",
    ]),
  },
  {
    code: "supervisor",
    name: "客服主管",
    permissions: [
      "conversation.read",
      "conversation.reply",
      "conversation.close",
      "customer.read",
      "customer.phone.reveal",
      "customer.note",
      "customer.tag",
      "customer.block",
      "customer.merge",
      "agent.read",
      "report.read",
      "order.read",
      "rpa.read",
      "rpa.account.recover",
      "channel.read",
      "incident.read",
      "incident.write",
    ],
  },
  {
    code: "agent",
    name: "客服人员",
    permissions: [
      "conversation.read",
      "conversation.reply",
      "conversation.close",
      "customer.read",
      "customer.note",
      "customer.tag",
      "order.read",
    ],
  },
  {
    code: "knowledge_admin",
    name: "知识管理员",
    permissions: ["knowledge.read", "knowledge.write", "knowledge.publish", "prompt.read", "prompt.write", "prompt.publish"],
  },
  {
    code: "operator",
    name: "运营人员",
    permissions: [
      "store.read",
      "store.write",
      "product.read",
      "product.write",
      "product.approve",
      "channel.read",
      "report.read",
      "rule.read",
      "rule.write",
    ],
  },
  { code: "report_viewer", name: "报表查看", permissions: ["report.read"] },
];
