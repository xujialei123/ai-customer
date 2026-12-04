/**
 * 指纹只识别同一次页面重放。
 * 它不是全局唯一键：客户隔一会儿再说一遍同样的话，必须当成新消息。
 */

export const REPLAY_WINDOW_MS = 90_000;

export interface FingerprintInput {
  platformCode: string;
  conversationKey: string;
  direction: "in" | "out";
  senderType: string;
  text: string;
}

/** 比较正文前先去掉空白和零宽字符，避免同一句因为排版差异变成两条。 */
export function normalizeMessageText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 指纹带上平台、会话、方向和发送方。客户和客服说同一句话不会撞成一条。 */
export function messageFingerprint(input: FingerprintInput): string {
  const body = normalizeMessageText(input.text).slice(0, 180);
  return `${input.platformCode}::${input.conversationKey}::${input.direction}::${input.senderType}::${body}`;
}

/** 只把 90 秒内、且当前最后一条就是同一句的重复读取当成页面重放。隔两分钟再说一次是新消息。 */
export function isPageReplay(
  last: { fingerprint: string; direction: string; receivedAt: Date } | null,
  incoming: { fingerprint: string; direction: string; receivedAt: Date },
): boolean {
  if (!last) return false;
  if (last.direction !== incoming.direction) return false;
  if (last.fingerprint !== incoming.fingerprint) return false;
  const gap = incoming.receivedAt.getTime() - last.receivedAt.getTime();
  return gap >= 0 && gap <= REPLAY_WINDOW_MS;
}

/**
 * 工作台能不能发送。
 * 待认领和还在 AI 手里的会话不能由当前客服直接发出。处理人不是自己也不行。
 */
export function replyBlockReason(input: {
  lifecycle: string;
  serviceMode: string;
  assigneeUserId: string | null;
  actorUserId: string;
}): string | null {
  if (input.lifecycle !== "open") return "会话已关闭";
  if (input.serviceMode === "pending_human") return "待认领";
  if (input.serviceMode === "ai") return "需先接管";
  if (input.serviceMode !== "human" || input.assigneeUserId !== input.actorUserId) return "需先接管";
  return null;
}

/** 关闭会话时写下一次客户消息该回到哪里。已解决回到 AI，未解决保持人工。 */
export function reopenPolicyForClose(resolution: "resolved" | "unresolved"): "ai" | "human" {
  return resolution === "resolved" ? "ai" : "human";
}

/** 重开后的接待模式。只有明确写了回到 AI 才回 AI，其余都等人工，避免未解决的会话又被自动接走。 */
export function serviceModeAfterReopen(policy: string): "ai" | "pending_human" {
  return policy === "ai" ? "ai" : "pending_human";
}

export type HandoverEscalation = "none" | "waiting_notice" | "waiting_severe" | "response_timeout";

/**
 * 超时只决定界面上的升级提示。
 * 不改处理人，也不把会话交还给 AI，避免两个人同时回复。
 */
export function handoverEscalation(input: {
  serviceMode: string;
  waitingSince: Date | null;
  lastInboundAt: Date | null;
  lastHumanOutboundAt: Date | null;
  now: Date;
}): HandoverEscalation {
  if (input.serviceMode === "pending_human" && input.waitingSince) {
    const waited = input.now.getTime() - input.waitingSince.getTime();
    if (waited >= 10 * 60 * 1000) return "waiting_severe";
    if (waited >= 3 * 60 * 1000) return "waiting_notice";
  }
  if (input.serviceMode === "human" && input.lastInboundAt) {
    const replied = input.lastHumanOutboundAt !== null && input.lastHumanOutboundAt.getTime() >= input.lastInboundAt.getTime();
    if (!replied && input.now.getTime() - input.lastInboundAt.getTime() >= 5 * 60 * 1000) return "response_timeout";
  }
  return "none";
}

export const AI_IDLE_CLOSE_MS = 30 * 60 * 1000;
export const SUPERVISOR_WAIT_MS = 2 * 60 * 60 * 1000;
export const ASSIGNEE_RELEASE_MS = 4 * 60 * 60 * 1000;
export const SEVERE_WAIT_MS = 8 * 60 * 60 * 1000;

/**
 * 客户消息之后一直没有人工回复。
 * 满 2 小时通知主管并记异常，满 8 小时升为严重。已经回复过的不算。
 * AI 会话不走这里，避免把还在自动接待的对话升成人工异常。
 */
export function unrepliedEscalation(input: {
  serviceMode: string;
  lifecycle: string;
  lastInboundAt: Date | null;
  lastHumanOutboundAt: Date | null;
  now: Date;
}): "none" | "supervisor" | "severe" {
  if (input.lifecycle !== "open") return "none";
  if (input.serviceMode !== "human" && input.serviceMode !== "pending_human") return "none";
  if (!input.lastInboundAt) return "none";
  const replied = input.lastHumanOutboundAt !== null && input.lastHumanOutboundAt.getTime() >= input.lastInboundAt.getTime();
  if (replied) return "none";
  const waited = input.now.getTime() - input.lastInboundAt.getTime();
  if (waited >= SEVERE_WAIT_MS) return "severe";
  if (waited >= SUPERVISOR_WAIT_MS) return "supervisor";
  return "none";
}

/**
 * 客户安静满 30 分钟后，只有全程都是 AI、最后一条出站已经送达、且没有未完成人工任务，才关闭。
 * 出现过人工或待接管的会话不关。最后一条是人工发出的也不关，避免把平台上的历史回复当成 AI 已解决。
 */
export function shouldCloseAiIdle(input: {
  serviceMode: string;
  lifecycle: string;
  lastInboundAt: Date | null;
  now: Date;
  hasOpenHumanTask: boolean;
  hasPendingOutbound: boolean;
  modeHistory: string[];
  lastOutbound: { senderType: string; deliveryStatus: string } | null;
}): boolean {
  if (input.lifecycle !== "open" || input.serviceMode !== "ai" || !input.lastInboundAt) return false;
  if (input.now.getTime() - input.lastInboundAt.getTime() < AI_IDLE_CLOSE_MS) return false;
  if (input.hasOpenHumanTask || input.hasPendingOutbound) return false;
  if (input.modeHistory.length === 0 || input.modeHistory.some((mode) => mode !== "ai")) return false;
  const last = input.lastOutbound;
  if (!last) return false;
  if (last.senderType !== "ai" && last.senderType !== "system_template") return false;
  return last.deliveryStatus === "sent";
}

/** 检索失败或查单失败时记未解决，其余 AI 超时关闭记已解决。 */
export function aiIdleResolution(lastRunReason: string | null): "resolved" | "unresolved" {
  if (lastRunReason === "retrieval_failed" || lastRunReason === "order_lookup_failed") return "unresolved";
  return "resolved";
}

/**
 * 人工会话里，客户消息满 4 小时仍没有更晚的人工回复，才放回待接管。
 * 已经回复过的不放。放回后模式是待接管，不是 AI。
 */
export function shouldReleaseAssignee(input: {
  serviceMode: string;
  lifecycle: string;
  lastInboundAt: Date | null;
  lastHumanOutboundAt: Date | null;
  now: Date;
}): boolean {
  if (input.lifecycle !== "open" || input.serviceMode !== "human" || !input.lastInboundAt) return false;
  const replied = input.lastHumanOutboundAt !== null && input.lastHumanOutboundAt.getTime() >= input.lastInboundAt.getTime();
  if (replied) return false;
  return input.now.getTime() - input.lastInboundAt.getTime() >= ASSIGNEE_RELEASE_MS;
}
