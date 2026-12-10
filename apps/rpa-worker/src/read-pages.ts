import type { Page } from "playwright";
import type { ListedSession } from "@aic/contracts";

export interface ListRead {
  login: boolean;
  /** 页面明确是「系统异常」或连续缺少列表结构。空列表本身不是失效。 */
  broken: boolean;
  structure: "list" | "missing";
  rows: ListedSession[];
  /** 列表里当前高亮/选中的会话昵称；气泡昵称读空时用来避免反复点同一个人。 */
  activeName?: string;
}

/**
 * 读美团左侧列表。不点会话，不关浮层，不点发送。
 * 新工作台在顶层文档；旧工作台的列表在 name=chat 的 iframe 里。
 */
export async function readMeituanList(page: Page): Promise<ListRead> {
  if (await page.evaluate(looksLikeLogin).catch(() => false)) {
    return { login: true, broken: false, structure: "missing", rows: [] };
  }
  const top = await page.evaluate(readSrimList).catch(() => null);
  if (top?.structure === "list") {
    return { login: false, broken: false, structure: "list", rows: top.rows, activeName: top.activeName || "" };
  }
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const inChat = frame.name() === "chat" || frame.url().includes("dzim");
    if (!inChat) continue;
    const old = await frame.evaluate(readDzimsList).catch(() => null);
    if (old?.structure === "list") {
      return { login: false, broken: false, structure: "list", rows: old.rows, activeName: old.activeName || "" };
    }
  }
  return { login: false, broken: false, structure: "missing", rows: [] };
}

/**
 * 读抖音会话卡。先确保停在「当前咨询」，并在未勾选时打开「只看未回复」。
 * 该勾选是开关：已勾选绝不再点，避免再点一次把列表清空。
 * 已打开「只看未回复」时，列表里的顾客卡都算待处理。
 * 当前咨询为空、卡片数为 0，是正常现象。
 */
export async function readDouyinList(page: Page): Promise<ListRead> {
  const filter = await ensureDouyinUnrepliedFilter(page);
  const read = await page.evaluate(readDouyinCards).catch(() => null);
  if (!read) return { login: false, broken: false, structure: "missing", rows: [] };
  if (read.login) return { login: true, broken: false, structure: "missing", rows: [] };
  if (read.broken) return { login: false, broken: true, structure: "missing", rows: [] };
  let rows = sessionsFromDouyinCards(read.cards).filter((row) => !isDouyinListNoise(row.name));
  if (filter.unrepliedOn) {
    rows = rows.map((row) => ({
      ...row,
      pendingReply: true,
      unread: row.unread > 0 ? row.unread : 1,
    }));
  }
  return {
    login: false,
    broken: false,
    structure: read.structure,
    rows,
  };
}

/**
 * 只在需要时点一次：当前咨询未选中则点；「只看未回复」未勾选则勾上。
 * 已勾选时不动，防止开关被关掉后列表变空。
 */
export async function ensureDouyinUnrepliedFilter(
  page: Page,
): Promise<{ tab: boolean; unreplied: boolean; unrepliedOn: boolean }> {
  const changed = await page.evaluate(() => {
    let tab = false;
    let unreplied = false;
    const current = Array.from(document.querySelectorAll("span")).find((el) => {
      const text = (el.textContent || "").replace(/\s+/g, "");
      return text === "当前咨询" && el.childElementCount === 0;
    });
    if (current && !/\btag-checked\b|life-im-pc-tag-checked/.test(String(current.className || ""))) {
      (current as HTMLElement).click();
      tab = true;
    }
    const label = Array.from(document.querySelectorAll("label")).find((el) =>
      /只看未回复/.test((el.textContent || "").replace(/\s+/g, "")),
    );
    let unrepliedOn = false;
    if (label) {
      const input = label.querySelector("input[type='checkbox']") as HTMLInputElement | null;
      unrepliedOn = Boolean(input?.checked) || /\bchecked\b/i.test(String(label.className || ""));
      if (!unrepliedOn) {
        (input || label).click();
        unreplied = true;
        unrepliedOn = true;
      }
    }
    return { tab, unreplied, unrepliedOn };
  }).catch(() => ({ tab: false, unreplied: false, unrepliedOn: false }));
  if (changed.tab || changed.unreplied) await new Promise((resolve) => setTimeout(resolve, 500));
  return changed;
}

export interface DouyinCardSnapshot {
  uname: string;
  raw: string;
  badgeText: string;
}

/**
 * 昵称以会话卡上的名字节点为准。整张卡的文字超过 200 字时，多半是日历浮层混进来了，
 * 不能用这段文字判断待回复，否则会把顾客漏掉或全部标成未回复。
 */
export function sessionsFromDouyinCards(cards: DouyinCardSnapshot[]): ListedSession[] {
  const rows: ListedSession[] = [];
  for (const card of cards) {
    const raw = card.raw.trim();
    const named = card.uname.trim();
    const name = named || nameFromCardText(raw);
    if (!name) continue;
    const preview = raw.length <= 200 ? raw : "";
    // 「1分钟」是相对时间，不能当成待回复；日历浮层数字也不能当角标。
    const pendingReply = /待回复|未回复/.test(preview);
    const badgeText = card.badgeText.trim();
    let unread = 0;
    if (/^\d{1,3}$/.test(badgeText)) {
      const parsed = Number.parseInt(badgeText, 10);
      if (Number.isFinite(parsed) && parsed > 0) unread = parsed;
    }
    if (!unread && pendingReply) unread = 1;
    rows.push({ name, unread, pendingReply });
  }
  return rows;
}

function nameFromCardText(raw: string): string {
  if (!raw || raw.length > 200) return "";
  const lines = raw.split(/\n/).map((line) => line.trim()).filter(Boolean);
  return lines.find((line) => line.length <= 40 && !/^\d+\s*(秒|分钟|小时|天)$/.test(line) && !/用户咨询|待回复|未回复|只看未回复/.test(line)) || "";
}

/** 平台通知和纯数字不是顾客。日历浮层和「预警通知」会混进会话卡，不能当成待回复的人。 */
export function isDouyinListNoise(name: string): boolean {
  const text = name.trim();
  if (!text) return true;
  if (/^\d+$/.test(text)) return true;
  return text === "预警通知" || text === "系统通知" || text === "平台通知";
}

/** 系统分配提示不算顾客待回复。evaluate 里要再写一遍同样规则，不能直接引用本函数。 */
export function isMeituanSystemAssign(text: string): boolean {
  return /系统已将会话分配/.test(text);
}

/** 在页面里判断是不是登录页。这个函数会交给 Playwright 序列化执行，不能引用外面的变量。 */
function looksLikeLogin(): boolean {
  const text = (document.body?.innerText || "").slice(0, 2000);
  return /扫码登录|请登录|账号登录|密码登录/.test(text);
}

/** 新经营宝列表。sessionItem 前缀会变哈希，所以不用整段 class。 */
function readSrimList(): { structure: "list" | "missing"; rows: ListedSession[]; activeName: string } {
  const panel = document.querySelector("#session-list-panel, textarea[placeholder*='回复顾客']");
  const items = Array.from(document.querySelectorAll('[class*="sessionItem_"]')).filter((element) => {
    const className = String(element.className || "");
    return /sessionItem_[A-Za-z0-9_-]+/.test(className) && !/sessionItemWrapper/.test(className);
  });
  if (!panel && items.length === 0) return { structure: "missing", rows: [], activeName: "" };
  const rows: ListedSession[] = [];
  let activeName = "";
  for (const element of items) {
    const nickname = (element.querySelector("[class*='sessionNickname_'], [class*='Nickname']")?.textContent || "").trim();
    const lines = (element.textContent || "").split(/\n/).map((line) => line.trim()).filter(Boolean);
    const name = nickname || lines[0] || "";
    if (!name) continue;
    const summary = (element.querySelector("[class*='summaryText_']")?.textContent || "").trim();
    const rowText = lines.join("\n");
    // 「系统已将会话分配」只是分配提示，不能当成顾客待回复，否则会永远占住美团不切抖音。
    const systemAssign = /系统已将会话分配/.test(rowText) || /系统已将会话分配/.test(summary);
    const pendingReply = !systemAssign && /待回复|未回复|超时未回|等待回复/.test(rowText);
    const badge = element.querySelector("[class*='unreadBadge'], [class*='Unread'], [class*='badge-text'], [class*='mtd-badge-text']");
    const badgeNumber = Number.parseInt((badge?.textContent || "").trim(), 10);
    let unread = badge && Number.isFinite(badgeNumber) && badgeNumber > 0 ? badgeNumber : 0;
    // 预览位置上的纯数字是未读角标，不是顾客最后一句话。
    if (!unread && /^\d{1,3}$/.test(summary)) unread = Number.parseInt(summary, 10) || 0;
    if (!unread && pendingReply) unread = 1;
    rows.push({ name, unread, pendingReply });
    const className = String(element.className || "");
    const selected =
      element.getAttribute("aria-selected") === "true"
      || /(?:^|[\s_-])(active|selected|current|checked|isActive|is-active|isSelected)(?:$|[\s_-])/i.test(className);
    if (selected) activeName = name;
  }
  return { structure: "list", rows, activeName };
}

/** 旧经营宝列表，跑在 name=chat 的 iframe 里。 */
function readDzimsList(): { structure: "list" | "missing"; rows: ListedSession[]; activeName: string } {
  const items = Array.from(document.querySelectorAll(".chat-list-item"));
  const composer = document.querySelector("pre.dzim-chat-input-container");
  if (items.length === 0 && !composer) return { structure: "missing", rows: [], activeName: "" };
  const rows: ListedSession[] = [];
  let activeName = "";
  for (const element of items) {
    const name = (element.querySelector(".userinfo-username, [class*='username']")?.textContent || "").trim();
    if (!name) continue;
    const badge = element.querySelector(".mtd-badge-text");
    const hidden = String(badge?.className || "").includes("mtd-badge-hidden");
    const badgeText = (badge?.textContent || "").trim();
    const parsed = Number.parseInt(badgeText, 10);
    let unread = !hidden && badge ? (Number.isFinite(parsed) && parsed > 0 ? parsed : 1) : 0;
    const rowText = element.textContent || "";
    const systemAssign = /系统已将会话分配/.test(rowText);
    const pendingReply = !systemAssign && /待回复|未回复|超时未回|等待回复/.test(rowText);
    if (!unread && pendingReply) unread = 1;
    rows.push({ name, unread, pendingReply });
    const className = String(element.className || "");
    if (/(?:^|[\s_-])(active|selected|current)(?:$|[\s_-])/i.test(className) || element.getAttribute("aria-selected") === "true") {
      activeName = name;
    }
  }
  return { structure: "list", rows, activeName };
}

/** 抖音会话卡。系统异常单独标坏页，空卡片列表不当成故障。 */
function readDouyinCards(): { login: boolean; broken: boolean; structure: "list" | "missing"; cards: DouyinCardSnapshot[] } {
  const text = document.body?.innerText || "";
  if (/扫码登录|请登录|账号登录/.test(text.slice(0, 2000))) {
    return { login: true, broken: false, structure: "missing", cards: [] };
  }
  if (text.includes("系统异常")) {
    return { login: false, broken: true, structure: "missing", cards: [] };
  }
  const cards = Array.from(document.querySelectorAll("[class*='contactCard'], [class*='ContactCard']")).filter((card) =>
    !card.querySelector("[class*='contactCard'], [class*='ContactCard']"),
  );
  const composer = Array.from(document.querySelectorAll("textarea, [contenteditable='true']")).some((element) => {
    const hint = `${element.getAttribute("placeholder") || ""} ${element.getAttribute("aria-label") || ""}`;
    return !/搜索/.test(hint);
  });
  if (cards.length === 0 && !composer) {
    return { login: false, broken: false, structure: "missing", cards: [] };
  }
  return {
    login: false,
    broken: false,
    structure: "list",
    cards: cards.map((card) => ({
      uname: (card.querySelector("[class*='uname']")?.textContent || "").trim(),
      raw: (card.textContent || "").trim(),
      badgeText: (card.querySelector("sup, [class*='badge'], [class*='unread'], [class*='Badge']")?.textContent || "").trim(),
    })),
  };
}
