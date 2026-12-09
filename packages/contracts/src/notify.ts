/** 同一平台、同一会话两次企微通知的最短间隔。 */
export const WECOM_COOLDOWN_MS = 300_000;

/**
 * 值班群正文。昵称只留首字。
 * 连续 6 位及以上数字视为手机号或单号，不写进群消息。
 */
export function wecomNoticeBody(input: {
  platform: string;
  reason: string;
  summary: string;
  nickname: string;
  conversationId?: string;
  workspaceBase?: string;
  /** 顾客入站图公开 URL；markdown 只放可点链接，真正出图另走 image 消息。 */
  imageUrl?: string | null;
}): string {
  const initial = [...input.nickname.trim()][0] ?? "客";
  const summary = input.summary.replace(/\d{6,}/g, "").trim().slice(0, 80);
  const lines = ["客服升级人工", `平台：${input.platform}`, `原因：${input.reason}`, `客户：${initial}*`, `摘要：${summary}`];
  const image = input.imageUrl?.trim() ?? "";
  if (image && /^https?:\/\//i.test(image)) {
    lines.push(`[查看顾客图片](${image})`);
  }
  const base = input.workspaceBase?.trim().replace(/\/$/, "");
  if (base && input.conversationId) {
    // 企微 markdown 用 [文字](url) 才会显示成可点链接；不带登录令牌。
    const href = `${base}/workspace?conversation=${input.conversationId}`;
    lines.push(`[打开工作台接管回复](${href})`);
  }
  return lines.join("\n");
}

/** 配置页只显示地址末四位。没配时返回空，页面写「未配置」。 */
export function webhookTail(url: string | undefined): string | null {
  const trimmed = url?.trim() ?? "";
  if (trimmed.length < 4) return null;
  return trimmed.slice(-4);
}

/** 边端曾经有过心跳，并且已经超过 3 分钟没再上报，才开离线异常。停用和从没心跳过的不开。 */
export const WORKER_OFFLINE_INCIDENT_MS = 3 * 60 * 1000;

export function shouldOpenWorkerIncident(input: { status: string; lastHeartbeatAt: Date | null; now: Date }): boolean {
  if (input.status === "disabled" || !input.lastHeartbeatAt) return false;
  return input.now.getTime() - input.lastHeartbeatAt.getTime() >= WORKER_OFFLINE_INCIDENT_MS;
}

/** 异常进群的正文。不写手机号，也不写成客户升级。 */
export function wecomIncidentBody(input: { title: string; detail: string }): string {
  const detail = input.detail.replace(/\d{6,}/g, "").trim().slice(0, 80);
  return ["边端异常", `标题：${input.title}`, `说明：${detail}`].join("\n");
}

/** 企微成功只认 errcode 正好等于 0。缺字段、字符串 0 或 HTTP 错误都算失败。 */
export function wecomAccepted(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  return (body as { errcode?: unknown }).errcode === 0;
}
