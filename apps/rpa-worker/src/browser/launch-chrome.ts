import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** 经营宝客服工作台。登录仍由人在这个窗口里扫码，这里不填密码。 */
export const MEITUAN_WORKBENCH_URL =
  "https://g.dianping.com/srimworkbench/home/index.html?appId=104&clientType=100900#/im/page/workbench/reception";

/** 不带 accountId 的来客地址会进「系统异常」，所以先开商家首页。 */
export const DOUYIN_HOME_URL = "https://life.douyin.com/p/home";

/** 从调试地址取出端口。没写端口时按协议给默认值。 */
export function debuggingPort(endpoint: string): number {
  const url = new URL(endpoint);
  return Number(url.port || (url.protocol === "https:" ? 443 : 80));
}

/** 带 accountId 的来客客服台才算工作台。空的 /cs/web 会进系统异常。 */
export function isDouyinWorkbenchUrl(value: string): boolean {
  return /life\.douyin\.com\/cs\/web/.test(value) && /[?&]accountId=/.test(value);
}

/** 来客的首页、登录页和客服台都算这个平台的标签，用来判断要不要再开一个。 */
export function isDouyinEntryUrl(value: string): boolean {
  return /life\.douyin\.com\/(cs\/web|p\/home|p\/login)/.test(value);
}

/**
 * 点「顾客咨询」会另开带 accountId 的工作台，首页还在。
 * 多个抖音标签只留工作台；留首页会把刚打开的咨询页关掉。
 */
export function preferredDouyinUrl(urls: string[]): string | undefined {
  return (
    urls.find((url) => isDouyinWorkbenchUrl(url))
    ?? urls.find((url) => /life\.douyin\.com\/cs\/web/.test(url))
    ?? urls.find((url) => url.includes("life.douyin.com/p/home"))
    ?? urls[0]
  );
}

/** 经营宝工作台和登录跳转都算美团标签。登录页也要认，否则巡检会每轮再开一个。 */
export function isMeituanEntryUrl(value: string): boolean {
  return /g\.dianping\.com\/(srimworkbench|dzim-main-pc)/.test(value) || /ecom\.meituan\.com\/bizaccount\/login/.test(value);
}

/** 抖音优先用上次进过「顾客咨询」后得到的地址。没有缓存就开首页，不打开会报错的空地址。 */
export function startupUrls(douyinWorkbenchUrl: string | null): [string, string] {
  const douyin = douyinWorkbenchUrl && isDouyinWorkbenchUrl(douyinWorkbenchUrl) ? douyinWorkbenchUrl : DOUYIN_HOME_URL;
  return [MEITUAN_WORKBENCH_URL, douyin];
}

/** 找本机 Chrome。不用 Playwright 自带浏览器，登录态留在这台已安装的 Chrome 里。 */
export function findChromeExecutable(explicitPath?: string): string | null {
  const candidates = [
    explicitPath,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter((item): item is string => Boolean(item));
  return candidates.find((item) => existsSync(item)) ?? null;
}

/** 专用用户目录。有 D 盘就放 D:\aic-edge，和员工日常 Chrome 分开。 */
export function chromeProfileDir(): string {
  if (process.env.EDGE_CHROME_PROFILE) return process.env.EDGE_CHROME_PROFILE;
  if (existsSync("D:\\")) return "D:\\aic-edge\\chrome-profile";
  const base = process.env.LOCALAPPDATA || tmpdir();
  return join(base, "aic-edge", "chrome-profile");
}

/** 读上次成功进入的来客地址。不是带 accountId 的工作台就当没有，避免下次打开系统异常页。 */
export function readDouyinWorkbenchUrl(profileDir: string): string | null {
  try {
    const saved = readFileSync(join(profileDir, "douyin-workbench.url"), "utf8").trim();
    return isDouyinWorkbenchUrl(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** 记住来客工作台地址，下次启动不用再从首页点一次。accountId 不写进仓库。 */
export function writeDouyinWorkbenchUrl(profileDir: string, value: string): void {
  if (!isDouyinWorkbenchUrl(value)) return;
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "douyin-workbench.url"), value, "utf8");
}

/** 调试端口是否已经有 Chrome 在听。有的话就附着，不再另开一个窗口。 */
export async function cdpListening(endpoint: string): Promise<boolean> {
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/json/version`, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * 调试端口没人听时，启动这一台专用 Chrome。
 * 用户目录和日常浏览器分开，避免抢掉已经打开的个人窗口，也避免两套登录态混在一起。
 */
export async function ensureDebugChrome(input: {
  endpoint: string;
  profileDir: string;
  chromePath?: string;
}): Promise<{ status: "already-listening" | "started" | "missing-binary"; profileDir: string }> {
  if (await cdpListening(input.endpoint)) return { status: "already-listening", profileDir: input.profileDir };
  const executable = findChromeExecutable(input.chromePath);
  if (!executable) return { status: "missing-binary", profileDir: input.profileDir };
  mkdirSync(input.profileDir, { recursive: true });
  const [meituanUrl, douyinUrl] = startupUrls(readDouyinWorkbenchUrl(input.profileDir));
  const child = spawn(
    executable,
    [
      `--remote-debugging-address=127.0.0.1`,
      `--remote-debugging-port=${debuggingPort(input.endpoint)}`,
      `--user-data-dir=${input.profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--new-window",
      meituanUrl,
      douyinUrl,
    ],
    { detached: true, stdio: "ignore", windowsHide: false },
  );
  child.unref();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await cdpListening(input.endpoint)) return { status: "started", profileDir: input.profileDir };
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return { status: "started", profileDir: input.profileDir };
}
