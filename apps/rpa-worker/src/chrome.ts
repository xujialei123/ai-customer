import { classifyTarget, type ActivePlatformCode, type PageState, type PageTarget } from "@aic/contracts";
import type { Browser, Page } from "playwright";

export interface OpenPage {
  page: Page;
  url: string;
  title: string;
}

/**
 * 附着已经开着的 Chrome，巡检期间保持这一条调试连接。
 * 每轮都 connect 再 close，会把员工正在看的窗口反复断开。进程退出时才断开，不关闭 Chrome。
 */
export class ChromeSession {
  private browser: Browser | null = null;
  private endpoint = "";

  /** 复用已有调试连接。断了才重连，避免每轮断开把页面状态打乱。 */
  async ensure(endpoint: string): Promise<boolean> {
    if (this.browser?.isConnected() && this.endpoint === endpoint) return true;
    await this.detach();
    try {
      const { chromium } = await import("playwright");
      this.browser = await chromium.connectOverCDP(endpoint);
      this.endpoint = endpoint;
      return true;
    } catch {
      this.browser = null;
      return false;
    }
  }

  /** 当前窗口里的 http 标签。about:blank 和扩展页不参与巡检。 */
  async listPages(): Promise<OpenPage[]> {
    if (!this.browser?.isConnected()) return [];
    const pages = this.browser.contexts().flatMap((context) => context.pages());
    const listed: OpenPage[] = [];
    for (const page of pages) {
      const url = page.url();
      if (!url.startsWith("http")) continue;
      let title = "";
      try {
        title = await page.title();
      } catch {
        title = "";
      }
      listed.push({ page, url, title });
    }
    return listed;
  }

  /** 平台页还没开时补一个标签。已经在巡检的窗口不会被关掉。 */
  async open(url: string): Promise<void> {
    const context = this.browser?.contexts()[0];
    if (!context) return;
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined);
  }

  /** 进程退出时断开调试连接。connectOverCDP 上的 close 不会关掉员工正在看的 Chrome。 */
  async detach(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    if (!browser) return;
    await browser.close().catch(() => undefined);
  }
}

/** 能读的标签优先。美团新旧入口、抖音带 accountId 的工作台都由地址决定。 */
export function pickOpenPage(pages: OpenPage[], platform: ActivePlatformCode): OpenPage | null {
  const ranked = pages
    .map((item) => ({ item, kind: classifyTarget(item) }))
    .filter((entry) => entry.kind.platform === platform);
  return ranked.find((entry) => entry.kind.page === "ready")?.item ?? ranked[0]?.item ?? null;
}

/**
 * 看浏览器当前前台是哪个客服 tab。用 visibilityState，比边端记忆的 foreground 更准。
 * 两个都不 visible 时返回 none（例如焦点在别的标签）。
 */
export async function detectCurrentTab(pages: OpenPage[]): Promise<"meituan" | "douyin" | "none"> {
  for (const platform of ["meituan", "douyin"] as const) {
    const opened = pickOpenPage(pages, platform);
    if (!opened) continue;
    const visible = await opened.page
      .evaluate(() => document.visibilityState === "visible")
      .catch(() => false);
    if (visible) return platform;
  }
  return "none";
}

/** 收成只含地址和标题的列表，判定函数不依赖 Playwright 对象。 */
export function targetsOf(pages: OpenPage[]): PageTarget[] {
  return pages.map((item) => ({ url: item.url, title: item.title }));
}

/** 地址看起来能读，但连续三次没有列表，就当成页面坏了，而不是空闲。 */
export function pageStateAfterRead(urlState: PageState, read: { login: boolean; broken: boolean; structure: "list" | "missing" }, misses: number): PageState {
  if (read.login) return "login_required";
  if (read.broken || (read.structure === "missing" && misses >= 3)) return "page_broken";
  if (urlState === "page_broken") return "page_broken";
  return urlState === "absent" ? "absent" : "ready";
}
