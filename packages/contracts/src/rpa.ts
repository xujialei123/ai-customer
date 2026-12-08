/**
 * 边端和云端共用的判定。
 * 选择器版本来自 2026-11 的实机页面。这里只判断该看哪一页、能不能占坑，不点击、不登录。
 */

import { replyNameListed } from "./ai-reply";

export const SELECTOR_PACK_VERSION = "2026-11";
export const EDGE_CONTRACT_VERSION = "1";
/** 占坑没确认前，20 秒内不允许另一轮再点发送。 */
export const CLAIM_WINDOW_MS = 20_000;
/** 超过 30 秒没有心跳，后台把这台边端显示为离线。 */
export const HEARTBEAT_OFFLINE_MS = 30_000;
/** 账号租约 60 秒。心跳大约每 10 秒续一次，断线后另一台也不能直接接过发送。 */
export const ACCOUNT_LEASE_MS = 60_000;

export type PageState = "absent" | "ready" | "login_required" | "page_broken";

/** 已实现巡检/收发的平台。 */
export type ActivePlatformCode = "meituan" | "douyin";

/**
 * 指纹表里认得的平台码。
 * fingerprint_only 的码只出现在 detected_platforms，不打开标签、不入库、不发送。
 */
export type KnownPlatformCode = ActivePlatformCode | "kuaishou";

export const ACTIVE_PLATFORM_CODES: readonly ActivePlatformCode[] = ["meituan", "douyin"];
export const KNOWN_PLATFORM_CODES: readonly KnownPlatformCode[] = ["meituan", "douyin", "kuaishou"];

export interface PageTarget {
  url: string;
  title: string;
}

const LOGIN = /登录|login|passport|sso/i;

/** 快手商家客服相关域名指纹。仅识别，第一期没有适配器收发。 */
export function isKuaishouFingerprintUrl(url: string): boolean {
  const value = url.toLowerCase();
  return (
    /kwaixiaodian\.com/.test(value)
    || (/kuaishou\.com/.test(value) && /\/(im|cs|chat|s\/)/.test(value))
  );
}

/** 用地址认平台。标题会从「经营宝聊天页」变成「经营宝商家IM工作台」，不能只靠标题。 */
export function classifyTarget(target: PageTarget): { platform: ActivePlatformCode | null; page: PageState } {
  const url = target.url.toLowerCase();
  const login = LOGIN.test(url) || target.title.includes("登录");
  // 未登录时经营宝会跳到 ecom.meituan.com，来客会停在 /p/login。这仍然是这两个平台的页面。
  if (url.includes("ecom.meituan.com/bizaccount/login") || url.includes("g.dianping.com/srimworkbench") || url.includes("g.dianping.com/dzim-main-pc")) {
    const onWorkbench = url.includes("g.dianping.com/srimworkbench") || url.includes("g.dianping.com/dzim-main-pc");
    return { platform: "meituan", page: login || !onWorkbench ? "login_required" : "ready" };
  }
  const douyin = url.includes("life.douyin.com/cs") || url.includes("life.douyin.com/p/login") || url.includes("life.douyin.com/p/home");
  if (url.includes("life.douyin.com/p/login")) return { platform: "douyin", page: "login_required" };
  if (url.includes("life.douyin.com/p/home")) return { platform: "douyin", page: "absent" };
  if (!douyin) return { platform: null, page: "absent" };
  if (login) return { platform: "douyin", page: "login_required" };
  // 不带 accountId 的来客地址会进「系统异常」。accountId 是品牌登录号，不能当成顾客。
  if (target.title.includes("系统异常") || (url.includes("/cs/web") && !url.includes("accountid="))) {
    return { platform: "douyin", page: "page_broken" };
  }
  return { platform: "douyin", page: "ready" };
}

/** 已知指纹匹配。含尚未实现收发的占位平台。 */
export function matchKnownFingerprint(target: PageTarget): KnownPlatformCode | null {
  const active = classifyTarget(target).platform;
  if (active) return active;
  if (isKuaishouFingerprintUrl(target.url)) return "kuaishou";
  return null;
}

/** 本轮 Chrome 标签命中的已知平台码（去重，保持登记顺序）。 */
export function listDetectedPlatforms(targets: PageTarget[]): KnownPlatformCode[] {
  const hit = new Set<KnownPlatformCode>();
  for (const target of targets) {
    const code = matchKnownFingerprint(target);
    if (code) hit.add(code);
  }
  return KNOWN_PLATFORM_CODES.filter((code) => hit.has(code));
}

/**
 * 未命中任何已知指纹的 http(s) 标签主机。
 * 只用于日志/心跳，绝不能触发收发。
 */
export function listUnknownTabHosts(targets: PageTarget[]): string[] {
  const hosts = new Set<string>();
  for (const target of targets) {
    if (matchKnownFingerprint(target)) continue;
    try {
      const host = new URL(target.url).host.toLowerCase();
      if (host) hosts.add(host);
    } catch {
      // 非法 URL 忽略
    }
  }
  return [...hosts].sort();
}

/** 同一平台有多个标签时，能读的优先于要登录的。 */
export function summarizePlatform(targets: PageTarget[], platform: ActivePlatformCode): PageState {
  const hits = targets.map(classifyTarget).filter((item) => item.platform === platform);
  if (hits.some((item) => item.page === "ready")) return "ready";
  if (hits.some((item) => item.page === "login_required")) return "login_required";
  if (hits.some((item) => item.page === "page_broken")) return "page_broken";
  return "absent";
}

export interface PatrolPlan {
  focus: "meituan" | "douyin" | "none";
  reason: string;
}

export interface ListedSession {
  name: string;
  unread: number;
  pendingReply: boolean;
}

/** 有未读或「待回复」才算这一轮还有事。没有角标的历史会话不拿来切换平台。 */
export function listNeedsAttention(rows: ListedSession[]): boolean {
  return rows.some((row) => row.unread > 0 || row.pendingReply);
}

/**
 * 白名单模式下：只有「会点开的」未读才算占住平台（待处理昵称唯一且在名单内）。
 * 否则名单外未读会永远占住美团，抖音标签再也切不过去。
 * 撞名只看待处理行：同一顾客活跃+历史两行时，只要待回复只有一条仍算占平台。
 */
export function listNeedsAttentionScoped(
  rows: ListedSession[],
  input: { audience: "all" | "whitelist"; names: string[] },
): boolean {
  if (input.audience === "all") return listNeedsAttention(rows);
  const pendingCounts = new Map<string, number>();
  for (const row of rows) {
    const name = row.name.trim();
    if (!name || (row.unread <= 0 && !row.pendingReply)) continue;
    pendingCounts.set(name, (pendingCounts.get(name) ?? 0) + 1);
  }
  return rows.some((row) => {
    const name = row.name.trim();
    if (!name) return false;
    if (row.unread <= 0 && !row.pendingReply) return false;
    if ((pendingCounts.get(name) ?? 0) > 1) return false;
    return replyNameListed(input.names, name);
  });
}

/** 同一屏两张同名卡都不能当已确认的顾客。巡检只标记，不点开。 */
export function hasDuplicateNames(rows: { name: string }[]): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    if (seen.has(name)) return true;
    seen.add(name);
  }
  return false;
}

/**
 * 先看当前浏览器前台 tab：它还有未读/待回复就本轮不切走，清完再换平台。
 * 当前 tab 空闲后：美团列表没读到或仍有未读时再切美团；否则才看抖音。
 * 抖音空闲看过之后进入冷却，避免每轮抢焦点；抖音自己还有未读时冷却让路。
 */
export function planPatrol(input: {
  meituan: PageState;
  douyin: PageState;
  meituanBusy: boolean;
  meituanListReady?: boolean;
  douyinBusy?: boolean;
  /** 浏览器当前前台客服 tab；未知时按 none，退回「先美团后抖音」。 */
  currentTab?: "meituan" | "douyin" | "none";
  now?: number;
  douyinCooldownUntil?: number;
}): PatrolPlan {
  const listReady = input.meituanListReady !== false;
  const now = input.now ?? 0;
  const cooling = (input.douyinCooldownUntil ?? 0) > now;
  const douyinBusy = Boolean(input.douyinBusy);
  const current = input.currentTab ?? "none";
  if (input.meituan === "login_required" && input.douyin === "login_required") {
    return { focus: "none", reason: "美团经营宝和抖音来客都需要登录" };
  }
  if (input.meituan === "login_required" && input.douyin !== "ready") {
    return { focus: "none", reason: "美团经营宝需要登录" };
  }
  if (input.douyin === "login_required" && input.meituan !== "ready") {
    return { focus: "none", reason: "抖音来客需要登录" };
  }

  // 当前前台还有事：先处理完，避免抖音未读没清就被美团未读抢走焦点（反之亦然）。
  if (current === "douyin" && input.douyin === "ready" && douyinBusy) {
    return { focus: "douyin", reason: "当前是抖音且还有未读，本轮不切走" };
  }
  if (current === "meituan" && input.meituan === "ready" && (!listReady || input.meituanBusy)) {
    return {
      focus: "meituan",
      reason: listReady ? "当前是美团且还有未读，本轮不切走" : "当前是美团且列表没读到，本轮不切走",
    };
  }

  if (input.meituan === "ready" && !listReady) {
    return { focus: "meituan", reason: "美团列表没读到，本轮不切到抖音" };
  }
  if (input.meituan === "ready" && input.meituanBusy) {
    return { focus: "meituan", reason: "美团还有未读，本轮切到美团" };
  }
  if (input.douyin === "ready" && cooling && !douyinBusy) {
    return { focus: "none", reason: "抖音冷却中，本轮不重复切到前台" };
  }
  if (input.douyin === "ready" && douyinBusy) {
    return { focus: "douyin", reason: "抖音还有未读，本轮切到抖音" };
  }
  if (input.meituan === "ready" && input.douyin === "ready") {
    return { focus: "douyin", reason: "美团这一轮没有待处理，可以看抖音" };
  }
  if (input.meituan === "ready") return { focus: "meituan", reason: "先看美团" };
  if (input.douyin === "ready") return { focus: "douyin", reason: "美团页面不在，只看抖音" };
  return { focus: "none", reason: "没有可巡检的客服页" };
}

/** 边端契约版本不一致时，云端仍收心跳，但不把发送任务交给它。 */
export function contractAcceptsSend(reported: string): boolean {
  return reported === EDGE_CONTRACT_VERSION;
}

/** 用最后一次心跳判断在线。停用的机器即使心跳还在，也显示为停用。 */
export function workerLiveness(
  status: string,
  lastHeartbeatAt: Date | null,
  now: Date,
): "online" | "offline" | "disabled" {
  if (status === "disabled") return "disabled";
  if (!lastHeartbeatAt) return "offline";
  if (now.getTime() - lastHeartbeatAt.getTime() > HEARTBEAT_OFFLINE_MS) return "offline";
  return "online";
}

export interface ClaimSnapshot {
  deliveryStatus: string;
  claimedAt: Date | null;
}

/** 已确认、已放弃、或 20 秒内有人占着，都不再点一次发送。 */
export function claimAction(state: ClaimSnapshot, now: Date): "claim" | "skip" | "takeover" {
  if (state.deliveryStatus === "sent" || state.deliveryStatus === "unknown" || state.deliveryStatus === "cancelled" || state.deliveryStatus === "held") {
    return "skip";
  }
  if (state.deliveryStatus === "claiming" && state.claimedAt) {
    const age = now.getTime() - state.claimedAt.getTime();
    if (age >= 0 && age < CLAIM_WINDOW_MS) return "skip";
    return "takeover";
  }
  if (state.deliveryStatus === "pending" || state.deliveryStatus === "claim_failed") return "claim";
  return "skip";
}

/**
 * 只有页面上看到自己的气泡，才允许记成已发送。
 * 调用方说发送了、但没有看到气泡，必须拒绝，不能写成成功。
 */
export function ackStatus(
  result: "sent" | "not_sent" | "uncertain",
  bubbleSeen: boolean,
): "sent" | "claim_failed" | "unknown" | "rejected" {
  if (result === "sent") return bubbleSeen ? "sent" : "rejected";
  if (result === "uncertain") return "unknown";
  return "claim_failed";
}
