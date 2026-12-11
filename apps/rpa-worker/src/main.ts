/**
 * 本机边端。同一台电脑上第二个进程直接退出。
 * 启动时读取仓库根目录的 .env，单独重启这个进程也能带上边端令牌。
 * 启动时拉起专用 Chrome（先开美团）；抖音仅在账号 active 时由巡检补开。
 * 每 5 秒读一次：先美团，还有未读就不切抖音；暂停平台不启页、不抢焦点。
 * 仅当云端 auto_send=true（管理端平台自动发送开闸）时才拉发送任务并点发送。不填写平台密码。
 */
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppLogger } from "@aic/logger";
import {
  hasDuplicateNames,
  listNeedsAttentionScoped,
  planPatrol,
  replyNameListed,
  summarizePlatform,
  type PageState,
} from "@aic/contracts";
import { execSync } from "node:child_process";
import {
  chromeProfileDir,
  DOUYIN_HOME_URL,
  ensureDebugChrome,
  isDouyinEntryUrl,
  isDouyinWorkbenchUrl,
  isMeituanEntryUrl,
  preferredDouyinUrl,
  MEITUAN_WORKBENCH_URL,
  readDouyinWorkbenchUrl,
  writeDouyinWorkbenchUrl,
} from "./browser/launch-chrome";
import { openDouyinSession, readDouyinThread } from "./adapters/douyin/read-thread";
import { douyinIngressItems, nextDouyinOpen } from "./adapters/douyin/transcript";
import {
  ackSendTask,
  postMeituanMessages,
  postProbeReport,
  postRecordingCapture,
  platformEdgeEnabled,
  CloudAuthError,
  pullCloud,
  pullSendTasks,
  type CloudView,
  type RecordedPackView,
} from "./adapters/meituan/cloud";
import { openRecordedSession, readRecordedSessionNames, readRecordedThread, sendRecordedReply } from "./adapters/recorded/playback";
import { nextRecordedOpen, recordedIngressItems } from "./adapters/recorded/transcript";
import { captureOneClick, pageMatchesPatterns, probeSelectors } from "./recording/capture";
import { openMeituanSession, readMeituanThread } from "./adapters/meituan/read-thread";
import { sendDouyinReply } from "./adapters/douyin/send";
import { sendMeituanReply } from "./adapters/meituan/send";
import { decideMeituanOpen, meituanIngressItems, type IngressDraft } from "./adapters/meituan/transcript";
import { ChromeSession, detectCurrentTab, pageStateAfterRead, pickOpenPage, targetsOf, type OpenPage } from "./chrome";
import { releaseLock, tryAcquireLock } from "./lock";
import { loadDotEnv } from "./load-env";
import { activePlatforms, detectFromTargets } from "./platform-registry";
import { isDouyinListNoise, readDouyinList, readMeituanList } from "./read-pages";

loadDotEnv();
/**
 * Windows：bat 里应先 chcp 65001；这里再尽力设一次（子进程 chcp 改不了父控制台，仅作兜底）。
 * 真正防乱码靠 @aic/logger 在 TTY 下同步 pretty（WriteConsoleW）。
 */
if (process.platform === "win32") {
  try {
    execSync("chcp 65001 >nul", { stdio: "ignore", windowsHide: true, shell: true });
  } catch {
    /* ignore */
  }
  process.env.PYTHONUTF8 = process.env.PYTHONUTF8 || "1";
}
const log = createAppLogger({ service: "rpa-worker" });

const lockPath = process.env.EDGE_LOCK_PATH || join(tmpdir(), "aic-edge.lock");
if (tryAcquireLock(lockPath) === "busy") {
  log.error("已有边端在运行，第二个进程退出");
  process.exit(1);
}
process.on("exit", () => releaseLock(lockPath));

const port = Number(process.env.EDGE_HEALTH_PORT ?? 3920);
const cdp = process.env.EDGE_CDP || "http://127.0.0.1:18800";
const apiBase = (process.env.EDGE_API_BASE || "").replace(/\/$/, "");
const workerToken = process.env.EDGE_WORKER_TOKEN || "";
const accountIds = (process.env.EDGE_ACCOUNT_IDS || "").split(",").map((item) => item.trim()).filter(Boolean).slice(0, 5);
const pollMs = positiveInt(process.env.EDGE_POLL_MS, 5_000);
const heartbeatMs = positiveInt(process.env.EDGE_HEARTBEAT_MS, 10_000);
const switchWaitMs = positiveInt(process.env.EDGE_SWITCH_WAIT_MS, 600);
const douyinCooldownMs = positiveInt(process.env.EDGE_DOUYIN_COOLDOWN_MS, 180_000);
const profileDir = chromeProfileDir();
let lastDouyinEntryAt = 0;
let lastMeituanOpenAt = 0;
let lastDouyinOpenAt = 0;
/** 上次确认打开的美团顾客；气泡昵称经常读空，没有它会把同一人再点一遍。 */
let lastMeituanCustomer = "";
/** 本轮入站已入库、还在等 AI/发送的顾客；有待回复时先不切，发完或角标消掉再切。 */
let holdCustomerAfterIngest = "";
/** hold 起始时间；超时或待回复角标消失后放开，避免云端没出任务时一直卡死。 */
let holdCustomerAfterIngestAt = 0;
const holdCustomerAfterIngestMaxMs = 90_000;
const lastRecordedOpenAt = new Map<string, number>();
let tokenWarned = false;
let meituanAccountWarned = false;
let lastMeituanSkipLog = "";
let cloud: CloudView = {
  meituanAccountId: "",
  douyinAccountId: "",
  audience: "whitelist",
  names: [],
  meituanLeaseHeld: false,
  douyinLeaseHeld: false,
  autoSend: false,
  recording: null,
  probe: null,
  recordedPacks: [],
  accounts: [],
};
let recordingBusy = false;
let lastProbePackId = "";
const seenMessageIds = new Set<string>();
/** 有其他待回复时切到下一位的最短间隔；默认 4 秒（够点开读气泡，避免两人来回空等）。 */
const meituanOpenCooldownMs = positiveInt(process.env.EDGE_MEITUAN_OPEN_MS, 4_000);
const recordedOpenCooldownMs = positiveInt(process.env.EDGE_RECORDED_OPEN_MS, 60_000);

const session = new ChromeSession();
process.on("SIGINT", () => {
  void session.detach().finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void session.detach().finally(() => process.exit(0));
});

let foreground: "meituan" | "douyin" | "none" = "none";
let douyinCooldownUntil = 0;
let lastHeartbeatAt = 0;
let lastSignature = "";
let meituanMisses = 0;
let douyinMisses = 0;

let latest = {
  chrome: "not-attached",
  playwright: false,
  meituan: "absent" as PageState,
  douyin: "absent" as PageState,
  detected: [] as string[],
  unknown_hosts: [] as string[],
  focus: "none",
  reason: "还没有巡检",
};
/** 未知主机只提示一次，避免每 5 秒刷屏。 */
const warnedUnknownHosts = new Set<string>();

createServer((_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ data: { role: "rpa-worker", pid: process.pid, auto_send: cloud.autoSend, ...latest }, error: null }));
}).listen(port, () => {
  log.info(
    `边端已监听 ${port}，云端 ${apiBase || "未配置"}。每 ${pollMs / 1000} 秒巡检一次；人工回复会点发送，AI 发送仍需管理端自动发送开闸。`,
  );
});

void startEdge();

/** 令牌被云端拒绝：退出码 78，安装包 start.cmd 会删 .env 并重新配置。 */
function exitForCloudAuth(where: string): never {
  log.error(
    `心跳被云端拒绝（${where}，云端 ${apiBase || "未配置"}）。令牌无效或已失效。关闭后将进入重新配置；也可开始菜单打开「AIC Edge Reconfigure」。`,
  );
  process.exit(78);
}

/** 先拉一次心跳拿到账号启停，再进巡检，避免首轮按「无账号」误开/误切暂停平台。 */
async function startEdge(): Promise<void> {
  if (apiBase && workerToken) {
    try {
      const view = await pullCloud({
        apiBase,
        token: workerToken,
        accountIds: accountIds.slice(0, 5),
        meituan: "absent",
        douyin: "absent",
        focus: "none",
        reason: "边端启动",
        chromeConnected: false,
      });
      if (view) {
        const learned = [
          view.meituanAccountId,
          view.douyinAccountId,
          ...view.accounts.filter((account) => account.automation_status === "active").map((account) => account.id),
        ].filter(Boolean);
        const again = learned.length > 0
          ? await pullCloud({
            apiBase,
            token: workerToken,
            accountIds: [...new Set(learned)].slice(0, 5),
            meituan: "absent",
            douyin: "absent",
            focus: "none",
            reason: "边端启动续租",
            chromeConnected: false,
          })
          : null;
        cloud = again ?? view;
        logCloudGates(cloud);
      }
    } catch (error) {
      if (error instanceof CloudAuthError) exitForCloudAuth("启动");
      log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "启动心跳失败，将在巡检中重试");
    }
  }
  await patrol();
}

/** 一直巡检。单轮失败只记日志，不退出，避免登录页一抖就把边端打掉。 */
async function patrol(): Promise<void> {
  for (;;) {
    const started = Date.now();
    try {
      const round = await inspectOnce(started);
      latest = {
        chrome: round.chromeConnected ? "attached" : "not-attached",
        playwright: round.chromeConnected,
        meituan: round.meituan,
        douyin: round.douyin,
        detected: round.detectedPlatforms,
        unknown_hosts: round.unknownTabHosts,
        focus: round.focus,
        reason: round.reason,
      };
      log.info(`巡检 ${round.reason}`);
      const signature = `${round.meituan}|${round.douyin}|${round.detectedPlatforms.join(",")}|${round.reason}`;
      const hasUploads = round.uploads.some((batch) => batch.items.length > 0);
      // 有待入库气泡时必须上报：不能等心跳节流，否则点开后读到的内容会被丢掉。
      if (hasUploads || started - lastHeartbeatAt >= heartbeatMs || signature !== lastSignature) {
        await report(round);
        lastHeartbeatAt = started;
        lastSignature = signature;
      }
      // 人工出站始终尝试拉任务；AI 是否可发由云端 may_send / auto_send 决定。
      if (round.chromeConnected) {
        await processOutboundSends();
      }
    } catch (error) {
      log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "本轮巡检失败");
    }
    const rest = pollMs - (Date.now() - started);
    if (rest > 0) await sleep(rest);
  }
}

/** 看一轮已启用的平台。暂停的账号对应平台不打开、不读列表、不排班。当前前台有未读就先清完再切。 */
async function inspectOnce(now: number): Promise<Round> {
  const launch = await ensureDebugChrome({ endpoint: cdp, profileDir, chromePath: process.env.EDGE_CHROME_PATH });
  if (launch.status === "missing-binary") {
    return emptyRound(false, "没有找到 Chrome，巡检无法打开经营宝和来客");
  }
  if (launch.status === "started") {
    log.info(`已启动 Chrome。调试端口 ${cdp}，用户目录 ${profileDir}`);
    log.info(`平台注册表：${activePlatforms().map((item) => item.code).join("、")}（active）；指纹占位见 registry`);
  }
  const connected = await session.ensure(cdp);
  if (!connected) {
    foreground = "none";
    meituanMisses = 0;
    douyinMisses = 0;
    return emptyRound(false, "Chrome 未附着");
  }
  const meituanEnabled = platformEdgeEnabled(cloud.accounts, "meituan");
  const douyinEnabled = platformEdgeEnabled(cloud.accounts, "douyin");
  let pages = await session.listPages();
  pages = await ensurePlatformTabs(pages, now, { meituan: meituanEnabled, douyin: douyinEnabled });
  const targets = targetsOf(pages);
  const detection = detectFromTargets(targets);
  noteUnknownHosts(detection.unknown_tab_hosts);
  let meituan = summarizePlatform(targets, "meituan");
  let douyin = summarizePlatform(targets, "douyin");
  const meituanPage = pickOpenPage(pages, "meituan");
  let meituanRows: { name: string; unread: number; pendingReply: boolean }[] = [];
  let meituanListReady = false;
  let meituanActiveName = "";

  if (meituanEnabled && meituan === "ready" && meituanPage) {
    const read = await readMeituanList(meituanPage.page);
    if (read.structure === "missing" && !read.login) meituanMisses += 1;
    else meituanMisses = 0;
    meituan = pageStateAfterRead(meituan, read, meituanMisses);
    meituanListReady = read.structure === "list";
    meituanRows = read.rows;
    meituanActiveName = (read.activeName || "").trim();
  } else if (!meituanEnabled) {
    meituanMisses = 0;
  }

  const audienceScope = { audience: cloud.audience, names: cloud.names };
  const meituanBusy =
    meituanEnabled
    && meituan === "ready"
    && meituanListReady
    && listNeedsAttentionScoped(meituanRows, audienceScope);

  // 先读抖音列表再排班：有未读时冷却必须让路，否则会一直停在「冷却中」切不过去。
  let douyinRows: { name: string; unread: number; pendingReply: boolean }[] = [];
  let douyinList: Awaited<ReturnType<typeof readDouyinList>> | null = null;
  const douyinPage = pickOpenPage(pages, "douyin");
  if (douyinEnabled && douyinPage && douyin !== "login_required") {
    douyinList = await readDouyinList(douyinPage.page);
    if (douyinList.structure === "missing" && !douyinList.login && !douyinList.broken) douyinMisses += 1;
    else douyinMisses = 0;
    douyin = pageStateAfterRead(douyin, douyinList, douyinMisses);
    douyinRows = douyinList.rows;
  } else if (!douyinEnabled) {
    douyinMisses = 0;
  }
  const douyinNames = douyinRows.filter((row) => !isDouyinListNoise(row.name));
  const douyinBusy =
    douyinEnabled
    && douyin === "ready"
    && douyinList?.structure === "list"
    && listNeedsAttentionScoped(douyinNames, audienceScope);

  // 以浏览器真实前台为准；读不到时退回本进程记忆的 foreground。
  const seenTab = await detectCurrentTab(pages);
  const currentTab = seenTab !== "none" ? seenTab : foreground;
  if (currentTab !== "none") foreground = currentTab;
  // 暂停平台对排班视为 absent，避免焦点切过去白跑。
  const plan = planPatrol({
    meituan: meituanEnabled ? meituan : "absent",
    douyin: douyinEnabled ? douyin : "absent",
    meituanBusy,
    meituanListReady: meituanEnabled && meituan === "ready" ? meituanListReady : true,
    douyinBusy,
    currentTab: meituanEnabled || douyinEnabled
      ? (currentTab === "meituan" && !meituanEnabled
        ? "none"
        : currentTab === "douyin" && !douyinEnabled
          ? "none"
          : currentTab)
      : "none",
    now,
    douyinCooldownUntil: douyinEnabled ? douyinCooldownUntil : 0,
  });

  if (plan.focus === "meituan" && meituanEnabled && meituanPage) await show("meituan", meituanPage);
  if (plan.focus === "douyin" && douyinEnabled && douyinPage) await show("douyin", douyinPage);

  let meituanUploads: IngressDraft[] = [];
  if (meituanEnabled && meituanListReady && meituanPage) {
    const read = await collectMeituan(meituanPage.page, meituanRows, now, meituanActiveName);
    meituanUploads = read.uploads;
    if (read.opened) log.info(`打开美团会话 ${read.opened}，只读气泡，不发送`);
  }

  let douyinUploads: IngressDraft[] = [];
  if (douyinEnabled && douyinPage && douyinList && douyin !== "login_required") {
    // 空闲看完才进冷却；还有未读则清冷却，下一轮继续留在抖音。
    if (plan.focus === "douyin" && (douyinList.structure === "list" || douyinList.login || douyinList.broken)) {
      douyinCooldownUntil = douyinBusy ? 0 : now + douyinCooldownMs;
    }
    const collected = await collectDouyin(douyinPage.page, douyinRows, now, plan.focus === "douyin");
    douyinUploads = collected.uploads;
    if (collected.opened) log.info(`打开抖音会话 ${collected.opened}，只读气泡，不发送`);
  }

  const recordedBatches = await collectRecorded(pages, now);
  const uploads = [
    { platform: "meituan" as const, items: meituanUploads },
    { platform: "douyin" as const, items: douyinUploads },
    ...recordedBatches,
  ].filter((batch) => batch.items.length > 0);
  const meituanDuplicate = hasDuplicateNames(meituanRows) ? "，列表有同名（仍点待回复行）" : "";
  const douyinDuplicate = hasDuplicateNames(douyinNames) ? "，列表有同名（仍点待回复行）" : "";
  const recordedNote = recordedBatches.length
    ? `，录制包 ${recordedBatches.map((item) => item.platform).join("/")}`
    : "";
  const counted =
    plan.focus === "douyin"
      ? `${counts("抖音", douyinNames)}${douyinDuplicate}`
      : plan.focus === "meituan"
        ? `${meituanListReady ? counts("美团", meituanRows) : ""}${meituanDuplicate}`
        : "";
  const scopeNote =
    cloud.audience === "whitelist" && (meituanBusy || douyinBusy)
      ? "，仅白名单未读占平台"
      : "";
  const pausedNote = [
    pauseSkipNote("meituan", meituanEnabled),
    pauseSkipNote("douyin", douyinEnabled),
  ].filter(Boolean).join("；");
  const reasonBase = pausedNote && plan.reason === "没有可巡检的客服页"
    ? pausedNote
    : `${plan.reason}${counted}${scopeNote}${recordedNote}${pausedNote ? `；${pausedNote}` : ""}`;
  return finish(
    true,
    meituan,
    douyin,
    plan.focus,
    reasonBase,
    uploads,
    detection.detected_platforms,
    detection.unknown_tab_hosts,
  );
}

/** 只为「账号已启用」的平台补入口。暂停/未登记的关掉遗留标签且不开新的；指纹占位平台绝不开。 */
async function ensurePlatformTabs(
  pages: OpenPage[],
  now: number,
  enabled: { meituan: boolean; douyin: boolean },
): Promise<OpenPage[]> {
  const closed = await closeExtraEntries(pages);
  if (closed) pages = await session.listPages();
  let changed = false;
  // 尚未拿到心跳账号列表时不要关页，避免冷启动把仅有的经营宝标签关掉。
  const accountsReady = cloud.accounts.length > 0;
  if (accountsReady && !enabled.douyin) {
    const douyinTabs = pages.filter((item) => isDouyinEntryUrl(item.url));
    if (douyinTabs.length > 0) {
      for (const tab of douyinTabs) await tab.page.close().catch(() => undefined);
      log.info("抖音账号未启用，已关掉遗留抖音标签");
      changed = true;
      pages = await session.listPages();
    }
  }
  if (accountsReady && !enabled.meituan) {
    const meituanTabs = pages.filter((item) => isMeituanEntryUrl(item.url));
    if (meituanTabs.length > 0) {
      for (const tab of meituanTabs) await tab.page.close().catch(() => undefined);
      log.info("美团账号未启用，已关掉遗留美团标签");
      changed = true;
      pages = await session.listPages();
    }
  }
  for (const def of activePlatforms()) {
    if (def.code === "meituan") {
      if (!enabled.meituan) continue;
      if (!pages.some((item) => isMeituanEntryUrl(item.url))) {
        await session.open(def.resolveOpenUrl?.(profileDir) ?? MEITUAN_WORKBENCH_URL);
        changed = true;
      }
      continue;
    }
    if (def.code === "douyin") {
      if (!enabled.douyin) continue;
      const douyin = pages.find((item) => isDouyinEntryUrl(item.url));
      if (!douyin) {
        await session.open(def.resolveOpenUrl?.(profileDir) ?? DOUYIN_HOME_URL);
        changed = true;
      } else if (isDouyinWorkbenchUrl(douyin.url)) {
        writeDouyinWorkbenchUrl(profileDir, douyin.url);
      } else if (douyin.url.includes("life.douyin.com/p/home") && now - lastDouyinEntryAt > 60_000) {
        lastDouyinEntryAt = now;
        const clicked = await douyin.page.evaluate(() => {
          const text = (document.body?.innerText || "").slice(0, 2000);
          if (/扫码登录|请登录|账号登录/.test(text)) return false;
          const hit = Array.from(document.querySelectorAll("a, button, [role='button'], span, div")).find((element) => {
            const label = (element.textContent || "").replace(/\s+/g, "");
            return label === "顾客咨询" || label.startsWith("顾客咨询");
          });
          if (!hit) return false;
          (hit as HTMLElement).click();
          return true;
        }).catch(() => false);
        if (clicked) changed = true;
      }
    }
  }
  if (!changed) return pages;
  await sleep(1200);
  return session.listPages();
}

/** 已登记但未启用时写进巡检原因，方便对照平台账号页。 */
function pauseSkipNote(code: "meituan" | "douyin", enabled: boolean): string {
  if (enabled) return "";
  const has = cloud.accounts.some((account) => account.platform_code === code);
  if (!has) return "";
  return code === "meituan" ? "美团账号已暂停，不启页不巡检" : "抖音账号已暂停，不启页不巡检";
}

/** 关掉同一平台多开的标签。抖音留下顾客咨询页，避免把刚打开的工作台当成多余标签关掉。 */
async function closeExtraEntries(pages: OpenPage[]): Promise<boolean> {
  let closed = false;
  closed = await closeAllBut(pages.filter((item) => isMeituanEntryUrl(item.url)), (matches) => matches.find((item) => /login/i.test(item.url)) ?? matches[0]) || closed;
  closed = await closeAllBut(pages.filter((item) => isDouyinEntryUrl(item.url)), (matches) => {
    const keepUrl = preferredDouyinUrl(matches.map((item) => item.url));
    return matches.find((item) => item.url === keepUrl) ?? matches[0];
  }) || closed;
  return closed;
}

/** 一组标签里只留 choose 选中的那一页。 */
async function closeAllBut(matches: OpenPage[], choose: (matches: OpenPage[]) => OpenPage): Promise<boolean> {
  if (matches.length <= 1) return false;
  const keep = choose(matches);
  let closed = false;
  for (const item of matches) {
    if (item.page === keep.page) continue;
    await item.page.close().catch(() => undefined);
    closed = true;
  }
  if (closed && keep.url.includes("life.douyin.com/cs/")) {
    log.info("抖音同时开着首页和顾客咨询，留下咨询页，关掉另一个标签");
  }
  return closed;
}

/** 切换前台。已经在这个平台上就不再 bringToFront，避免每 5 秒抢一次窗口焦点。 */
async function show(platform: "meituan" | "douyin", opened: OpenPage): Promise<void> {
  if (foreground === platform) return;
  if (foreground !== "none") await sleep(switchWaitMs);
  await opened.page.bringToFront();
  foreground = platform;
}

/**
 * 读当前打开的美团会话。点的是会话行；发送走出站任务。
 * 当前会话仍有待回复且消息已入库时先不切，避免两人来回抢；角标消掉后再切下一位。
 * 云端还没告诉范围时不点，避免把名单外的顾客点开。
 */
async function collectMeituan(
  page: OpenPage["page"],
  rows: { name: string; unread: number; pendingReply: boolean }[],
  now: number,
  listActiveName = "",
): Promise<{ uploads: IngressDraft[]; opened: string }> {
  const guessedOpen = listActiveName.trim() || lastMeituanCustomer;
  const currentRowPending = rows.some((row) => {
    const name = row.name.trim();
    return Boolean(name && name === guessedOpen && (row.unread > 0 || row.pendingReply));
  });
  const otherPending =
    !currentRowPending
    && rows.some((row) => {
      const name = row.name.trim();
      if (!name || name === guessedOpen) return false;
      if (row.unread <= 0 && !row.pendingReply) return false;
      if (cloud.audience === "whitelist" && !replyNameListed(cloud.names, name)) return false;
      return true;
    });
  // 确定会切走时才不翻历史；当前还要接着处理时照常上滚读气泡。
  const bubbles = await readMeituanThread(page, { scrollHistory: !otherPending });
  const items = meituanIngressItems({
    bubbles,
    now: new Date(now),
    fallbackNickname: guessedOpen,
  });
  const openCustomer =
    (items[0]?.nickname || "").trim()
    || guessedOpen;
  if (openCustomer) lastMeituanCustomer = openCustomer;
  const allowed = cloud.meituanAccountId
    ? items.filter((item) => cloud.audience === "all" || replyNameListed(cloud.names, item.nickname))
    : [];
  const uploads = allowed.filter((item) => !seenMessageIds.has(item.platformMessageId));
  if (!cloud.meituanAccountId) {
    if (!meituanAccountWarned) {
      log.info("云端没有可用的美团平台账号（需在管理端登记并设为启用），本机只读列表不点开、不入库");
      meituanAccountWarned = true;
    }
    return { uploads, opened: "" };
  }
  // hold 超时或待回复角标已消：放开，避免云端没生成发送任务时一直不切。
  if (
    holdCustomerAfterIngest
    && (now - holdCustomerAfterIngestAt >= holdCustomerAfterIngestMaxMs
      || !rows.some(
        (row) =>
          row.name.trim() === holdCustomerAfterIngest
          && (row.unread > 0 || row.pendingReply),
      ))
  ) {
    holdCustomerAfterIngest = "";
    holdCustomerAfterIngestAt = 0;
  }
  // 仅本轮新入站或「已入库还在等回复」时按住；老历史不能把漏采的新表情卡死。
  const currentIngested =
    Boolean(openCustomer)
    && (
      uploads.some((item) => item.direction === "in")
      || holdCustomerAfterIngest === openCustomer
    );
  const decision = decideMeituanOpen({
    rows,
    openCustomer,
    audience: cloud.audience,
    names: cloud.names,
    now,
    lastOpenAt: lastMeituanOpenAt,
    cooldownMs: meituanOpenCooldownMs,
    currentIngested,
  });
  if (!decision.open) {
    if (decision.pending.length > 0) {
      const line = `${decision.reason}|${decision.pending.slice(0, 8).join(",")}|${openCustomer}`;
      if (line !== lastMeituanSkipLog) {
        lastMeituanSkipLog = line;
        log.info(
          `美团未点开：${decision.reason}；待回复=[${decision.pending.slice(0, 8).join("、")}]；白名单=[${cloud.names.slice(0, 8).join("、")}]；当前打开=${openCustomer || "无"}`,
        );
      }
    }
    return { uploads, opened: "" };
  }
  lastMeituanSkipLog = "";
  const openedName = decision.open;
  const opened = await openMeituanSession(page, openedName);
  if (!opened) {
    log.info(`美团会话未能点开 ${openedName}（列表有此名但点击未命中）`);
    return { uploads, opened: "" };
  }
  lastMeituanOpenAt = now;
  lastMeituanCustomer = openedName;
  // 点开后等气泡挂上再读；文本 data-msg-id，图片表情常见 data-message-id。
  await page.waitForSelector("[data-msg-id], [data-message-id]", { timeout: 4_000 }).catch(() => null);
  await sleep(400);
  const afterBubbles = await readMeituanThread(page);
  const afterItems = meituanIngressItems({
    bubbles: afterBubbles,
    now: new Date(now),
    fallbackNickname: openedName,
  });
  const afterAllowed = afterItems.filter((item) => cloud.audience === "all" || replyNameListed(cloud.names, item.nickname));
  const afterUploads = afterAllowed.filter((item) => !seenMessageIds.has(item.platformMessageId));
  if (afterUploads.length === 0) {
    log.info(
      `美团已点开 ${openedName} 但无可入库气泡（DOM ${afterBubbles.length}，可解析 ${afterItems.length}）`,
    );
  }
  const merged = [...uploads];
  const seen = new Set(merged.map((item) => item.platformMessageId));
  for (const item of afterUploads) {
    if (seen.has(item.platformMessageId)) continue;
    seen.add(item.platformMessageId);
    merged.push(item);
  }
  return { uploads: merged, opened: openedName };
}

/**
 * 读当前打开的抖音会话。只有轮到抖音前台时才点开下一位，点的是会话卡，不是发送。
 * 美团未读期间不点，避免后台把正在看的顾客换成别人。
 */
async function collectDouyin(
  page: OpenPage["page"],
  rows: { name: string; unread: number; pendingReply: boolean }[],
  now: number,
  allowOpen: boolean,
): Promise<{ uploads: IngressDraft[]; opened: string }> {
  const thread = await readDouyinThread(page);
  const items = douyinIngressItems({ customer: thread.customer, bubbles: thread.bubbles, now: new Date(now) });
  const allowed = cloud.douyinAccountId
    ? items.filter((item) => cloud.audience === "all" || replyNameListed(cloud.names, item.nickname))
    : [];
  const uploads = allowed.filter((item) => !seenMessageIds.has(item.platformMessageId));
  if (!allowOpen || !cloud.douyinAccountId) return { uploads, opened: "" };
  const openedName = nextDouyinOpen({
    rows,
    openCustomer: thread.customer,
    audience: cloud.audience,
    names: cloud.names,
    now,
    lastOpenAt: lastDouyinOpenAt,
    cooldownMs: meituanOpenCooldownMs,
  });
  if (!openedName) return { uploads, opened: "" };
  const opened = await openDouyinSession(page, openedName);
  if (!opened) {
    log.info(`抖音会话未能点开 ${openedName}`);
    return { uploads, opened: "" };
  }
  lastDouyinOpenAt = now;
  await sleep(700);
  const after = await readDouyinThread(page);
  const afterItems = douyinIngressItems({
    customer: after.customer || openedName,
    bubbles: after.bubbles,
    now: new Date(now),
  });
  const afterAllowed = afterItems.filter((item) => cloud.audience === "all" || replyNameListed(cloud.names, item.nickname));
  const afterUploads = afterAllowed.filter((item) => !seenMessageIds.has(item.platformMessageId));
  const merged = [...uploads];
  const seen = new Set(merged.map((item) => item.platformMessageId));
  for (const item of afterUploads) {
    if (seen.has(item.platformMessageId)) continue;
    seen.add(item.platformMessageId);
    merged.push(item);
  }
  return { uploads: merged, opened: openedName };
}

/** 已发布选择器包：匹配 URL 后只读列表与气泡；需账号租约。 */
async function collectRecorded(pages: OpenPage[], now: number): Promise<UploadBatch[]> {
  const batches: UploadBatch[] = [];
  for (const pack of cloud.recordedPacks) {
    if (!pack.account_id) continue;
    if (recordingBusy && cloud.recording?.platform_code === pack.platform_code) continue;
    const page = pages.find((item) => pageMatchesPatterns(item.url, pack.url_patterns)) ?? null;
    if (!page) continue;
    const names = await readRecordedSessionNames(page.page, pack.document);
    const rows = names.map((name) => ({ name }));
    if (!rows.length) continue;
    const openCustomer = "";
    const lastOpen = lastRecordedOpenAt.get(pack.platform_code) ?? 0;
    const openedName = nextRecordedOpen({
      rows,
      openCustomer,
      audience: cloud.audience,
      names: cloud.names,
      now,
      lastOpenAt: lastOpen,
      cooldownMs: recordedOpenCooldownMs,
    });
    let customer = openedName || rows[0]?.name || "";
    if (openedName) {
      const opened = await openRecordedSession(page.page, pack.document, openedName);
      if (opened) {
        lastRecordedOpenAt.set(pack.platform_code, now);
        log.info(`打开录制平台会话 ${pack.platform_code}/${openedName}，只读气泡`);
      } else {
        customer = "";
      }
    }
    if (!customer) continue;
    const bubbles = await readRecordedThread(page.page, pack.document);
    const items = recordedIngressItems({
      platformCode: pack.platform_code,
      customer,
      bubbles,
      now: new Date(now),
    });
    const allowed = items.filter((item) => cloud.audience === "all" || replyNameListed(cloud.names, item.nickname));
    const uploads = allowed.filter((item) => !seenMessageIds.has(item.platformMessageId));
    if (uploads.length) {
      batches.push({ platform: pack.platform_code, accountId: pack.account_id, items: uploads });
    }
  }
  return batches;
}

/** 收成一轮结果。原因截断，避免心跳把整页文本带上去。 */
function finish(
  chromeConnected: boolean,
  meituan: PageState,
  douyin: PageState,
  focus: Round["focus"],
  reason: string,
  uploads: UploadBatch[],
  detectedPlatforms: string[] = [],
  unknownTabHosts: string[] = [],
): Round {
  return {
    chromeConnected,
    meituan,
    douyin,
    focus,
    reason: reason.slice(0, 200),
    uploads,
    detectedPlatforms,
    unknownTabHosts,
  };
}

function emptyRound(chromeConnected: boolean, reason: string): Round {
  return finish(chromeConnected, "absent", "absent", "none", reason, []);
}

function noteUnknownHosts(hosts: string[]): void {
  for (const host of hosts) {
    if (warnedUnknownHosts.has(host)) continue;
    warnedUnknownHosts.add(host);
    log.info(`发现未登记平台标签主机 ${host}：只记日志，不收发、不自动配置`);
  }
}

/** 把列表规模写进巡检原因，方便在日志里看出有没有读到会话。 */
function counts(label: string, rows: { unread: number; pendingReply: boolean }[]): string {
  const unread = rows.filter((row) => row.unread > 0).length;
  const pending = rows.filter((row) => row.pendingReply).length;
  return `（${label} ${rows.length} 个会话，未读 ${unread}，待回复 ${pending}）`;
}

let lastGateLine = "";
/** 心跳后打一次闸门摘要，方便对照「不切会话 / 不自动发」。 */
function logCloudGates(view: CloudView): void {
  const accountSummary = view.accounts
    .map((account) => `${account.platform_code}:${account.automation_status || "?"}:${account.id.slice(0, 8)}`)
    .join(",");
  const line = [
    `auto_send=${view.autoSend ? "on" : "off"}`,
    `audience=${view.audience}`,
    `names=${view.names.length}`,
    `meituan=${platformGateLabel(view, "meituan")}`,
    `douyin=${platformGateLabel(view, "douyin")}`,
    `accounts=[${accountSummary || "none"}]`,
  ].join(" ");
  if (line === lastGateLine) return;
  lastGateLine = line;
  log.info(
    `云端闸门 ${line}${view.names.length ? `；白名单=[${view.names.slice(0, 8).join("、")}]` : "；白名单为空（不会点开/入库）"}`,
  );
}

/** missing=未登记；paused=有号但未启用；lease_ok/no_lease=已启用后的租约。 */
function platformGateLabel(view: CloudView, code: "meituan" | "douyin"): string {
  const matched = view.accounts.filter((account) => account.platform_code === code);
  if (matched.length === 0) return "missing";
  if (!matched.some((account) => account.automation_status === "active")) return "paused";
  const held = code === "meituan" ? view.meituanLeaseHeld : view.douyinLeaseHeld;
  return held ? "lease_ok" : "no_lease";
}

/**
 * 有令牌才心跳。心跳拿到对应平台的账号租约后，才把这一轮新气泡入库。
 * 没配令牌时仍然巡检，消息留在页面上。
 */
async function report(round: Round): Promise<void> {
  if (!apiBase || !workerToken) {
    if (!tokenWarned) {
      log.info("未配置边端令牌，美团消息只读取，不入库");
      tokenWarned = true;
    }
    return;
  }
  try {
    const recordedIds = cloud.recordedPacks.map((pack) => pack.account_id).filter(Boolean);
    const known = [cloud.meituanAccountId, cloud.douyinAccountId, ...recordedIds].filter(Boolean);
    const requested = (known.length > 0 ? known : accountIds).slice(0, 5);
    let view: CloudView | null;
    try {
      view = await pullCloud({
        apiBase,
        token: workerToken,
        accountIds: requested,
        meituan: round.meituan,
        douyin: round.douyin,
        focus: round.focus,
        reason: round.reason,
        chromeConnected: round.chromeConnected,
        detectedPlatforms: round.detectedPlatforms,
        unknownTabHosts: round.unknownTabHosts,
      });
    } catch (error) {
      if (error instanceof CloudAuthError) exitForCloudAuth("巡检");
      throw error;
    }
    if (!view) {
      log.error(
        `心跳没有被接受（云端 ${apiBase || "未配置"}）。请确认地址/令牌：开始菜单打开「AIC Edge Reconfigure」，或检查本机 .env 里的 EDGE_API_BASE / EDGE_WORKER_TOKEN。`,
      );
      return;
    }
    const packAccountIds = view.recordedPacks.map((pack) => pack.account_id).filter(Boolean);
    const activeIds = view.accounts
      .filter((account) => account.automation_status !== "paused" && account.automation_status !== "disabled")
      .map((account) => account.id);
    const learned = [...new Set([
      view.meituanAccountId,
      view.douyinAccountId,
      ...packAccountIds,
      ...activeIds,
    ].filter(Boolean))].slice(0, 5);
    const needLeaseRetry =
      learned.some((accountId) => !requested.includes(accountId))
      || (Boolean(view.meituanAccountId) && !view.meituanLeaseHeld)
      || (Boolean(view.douyinAccountId) && !view.douyinLeaseHeld);
    if (needLeaseRetry && learned.length > 0) {
      let again: CloudView | null;
      try {
        again = await pullCloud({
          apiBase,
          token: workerToken,
          accountIds: learned,
          meituan: round.meituan,
          douyin: round.douyin,
          focus: round.focus,
          reason: round.reason,
          chromeConnected: round.chromeConnected,
          detectedPlatforms: round.detectedPlatforms,
          unknownTabHosts: round.unknownTabHosts,
        });
      } catch (error) {
        if (error instanceof CloudAuthError) exitForCloudAuth("续租");
        throw error;
      }
      if (again) view = again;
    }
    cloud = view;
    logCloudGates(view);
    if (view.recording && !recordingBusy) {
      void runRecordingCapture(view.recording).catch((error) => {
        log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "录制采集失败");
      });
    }
    if (view.probe && view.probe.pack_id !== lastProbePackId) {
      void runProbe(view.probe).catch((error) => {
        log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "地标试跑失败");
      });
    }
    for (const batch of round.uploads) {
      const accountId =
        batch.accountId
        || (batch.platform === "meituan" ? view.meituanAccountId : batch.platform === "douyin" ? view.douyinAccountId : "");
      const held =
        batch.platform === "meituan"
          ? view.meituanLeaseHeld
          : batch.platform === "douyin"
            ? view.douyinLeaseHeld
            : view.recordedPacks.some((pack) => pack.platform_code === batch.platform && pack.lease_held);
      const label =
        batch.platform === "meituan" ? "美团" : batch.platform === "douyin" ? "抖音" : `录制:${batch.platform}`;
      if (!held || !accountId) {
        log.error(
          `${label}跳过入库：无租约或无账号（held=${held}，account=${accountId || "空"}，条数=${batch.items.length}）`,
        );
        continue;
      }
      const posted = await postMeituanMessages({
        apiBase,
        token: workerToken,
        accountId,
        items: batch.items,
      });
      if (!posted) {
        log.error(`${label}消息没有入库`);
        continue;
      }
      if (posted.error) {
        log.error(`${label}消息没有入库：${posted.error}`);
        continue;
      }
      for (const item of batch.items) {
        seenMessageIds.add(item.platformMessageId);
        const nick = item.nickname.trim();
        if (nick && item.direction === "in" && posted.accepted > 0) {
          holdCustomerAfterIngest = nick;
          holdCustomerAfterIngestAt = Date.now();
        }
      }
      if (posted.accepted > 0 || posted.skipped > 0 || posted.duplicate > 0) {
        log.info(`${label}入库 新 ${posted.accepted}，重复 ${posted.duplicate}，名单外 ${posted.skipped}`);
      }
    }
  } catch (error) {
    if (error instanceof CloudAuthError) exitForCloudAuth("巡检");
    log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "心跳发送失败");
  }
}

/**
 * 拉发送任务并在平台点发送。
 * 人工工作台回复始终可发；AI 仅当云端 auto_send 且 may_send 为真。
 */
async function processOutboundSends(): Promise<void> {
  if (!apiBase || !workerToken) return;
  const pulled = await pullSendTasks({ apiBase, token: workerToken });
  if (pulled.tasks.length === 0) return;
  const meituanEnabled = platformEdgeEnabled(cloud.accounts, "meituan");
  const douyinEnabled = platformEdgeEnabled(cloud.accounts, "douyin");
  const pages = await session.listPages();
  const meituanPage = meituanEnabled ? pickOpenPage(pages, "meituan") : undefined;
  const douyinPage = douyinEnabled ? pickOpenPage(pages, "douyin") : undefined;
  for (const task of pulled.tasks) {
    if (!task.may_send) continue;
    const text = String(task.payload?.text ?? "").trim();
    const nickname = String(task.payload?.nickname ?? "").trim();
    const platform = String(task.payload?.platform_code ?? "");
    if (!text || !nickname) {
      await ackSendTask({ apiBase, token: workerToken, taskId: task.id, result: "not_sent", bubbleSeen: false, errorCode: "missing_payload" });
      continue;
    }
    if (platform === "douyin") {
      if (!douyinEnabled || !douyinPage) {
        await ackSendTask({ apiBase, token: workerToken, taskId: task.id, result: "not_sent", bubbleSeen: false, errorCode: "douyin_page_missing" });
        continue;
      }
      await show("douyin", douyinPage);
      const sent = await sendDouyinReply(douyinPage.page, { nickname, text });
      const ok = await ackSendTask({
        apiBase,
        token: workerToken,
        taskId: task.id,
        result: sent.result,
        bubbleSeen: sent.bubbleSeen,
        errorCode: sent.bubbleSeen ? undefined : "bubble_missing",
      });
      log.info(`抖音发送 ${nickname} → ${sent.result}${ok ? "" : "（回执失败）"}`);
      continue;
    }
    if (platform === "meituan" || !platform) {
      if (!meituanEnabled || !meituanPage) {
        await ackSendTask({ apiBase, token: workerToken, taskId: task.id, result: "not_sent", bubbleSeen: false, errorCode: "meituan_page_missing" });
        continue;
      }
      await show("meituan", meituanPage);
      const sent = await sendMeituanReply(meituanPage.page, { nickname, text });
      const ok = await ackSendTask({
        apiBase,
        token: workerToken,
        taskId: task.id,
        result: sent.result,
        bubbleSeen: sent.bubbleSeen,
        errorCode: sent.bubbleSeen ? undefined : "bubble_missing",
      });
      log.info(`美团发送 ${nickname} → ${sent.result}${ok ? "" : "（回执失败）"}`);
      if (sent.result === "sent" || sent.bubbleSeen) {
        lastMeituanCustomer = nickname;
        if (holdCustomerAfterIngest === nickname) {
          holdCustomerAfterIngest = "";
          holdCustomerAfterIngestAt = 0;
        }
      }
      continue;
    }
    const pack = cloud.recordedPacks.find((item) => item.platform_code === platform) as RecordedPackView | undefined;
    if (!pack) {
      await ackSendTask({ apiBase, token: workerToken, taskId: task.id, result: "not_sent", bubbleSeen: false, errorCode: "recorded_pack_missing" });
      continue;
    }
    const recordedPage =
      pages.find((item) => pageMatchesPatterns(item.url, pack.url_patterns))
      ?? pages.find((item) => item.url.startsWith("http"))
      ?? null;
    if (!recordedPage) {
      await ackSendTask({ apiBase, token: workerToken, taskId: task.id, result: "not_sent", bubbleSeen: false, errorCode: "recorded_page_missing" });
      continue;
    }
    await recordedPage.page.bringToFront().catch(() => undefined);
    const sent = await sendRecordedReply(recordedPage.page, pack.document, { nickname, text });
    const ok = await ackSendTask({
      apiBase,
      token: workerToken,
      taskId: task.id,
      result: sent.result,
      bubbleSeen: sent.bubbleSeen,
      errorCode: sent.bubbleSeen ? undefined : "bubble_missing",
    });
    log.info(`录制平台发送 ${platform}/${nickname} → ${sent.result}${ok ? "" : "（回执失败）"}`);
  }
}

async function runRecordingCapture(directive: NonNullable<CloudView["recording"]>): Promise<void> {
  if (!apiBase || !workerToken || recordingBusy) return;
  recordingBusy = true;
  try {
    log.info(`录制中 [${directive.platform_name}] ${directive.instruction}`);
    const pages = await session.listPages();
    const page =
      pages.find((item) => pageMatchesPatterns(item.url, directive.url_patterns))
      ?? pages.find((item) => item.url.startsWith("http"))
      ?? null;
    if (!page) {
      log.info("录制：没有可用标签页，请先打开目标客服页");
      return;
    }
    await page.page.bringToFront().catch(() => undefined);
    const hit = await captureOneClick(page.page, 180_000);
    if (!hit?.css) {
      log.info("录制：本轮未点选或超时");
      return;
    }
    const ok = await postRecordingCapture({
      apiBase,
      token: workerToken,
      sessionId: directive.session_id,
      slotKey: directive.slot_key,
      css: hit.css,
      tag: hit.tag,
      textSample: hit.text_sample,
      pageUrl: hit.page_url,
    });
    log.info(ok ? `录制已上报 ${directive.slot_key} → ${hit.css}` : "录制上报失败");
  } finally {
    recordingBusy = false;
  }
}

async function runProbe(directive: NonNullable<CloudView["probe"]>): Promise<void> {
  if (!apiBase || !workerToken) return;
  lastProbePackId = directive.pack_id;
  log.info(`地标试跑 ${directive.platform_code} pack=${directive.pack_id}`);
  const pages = await session.listPages();
  const page =
    pages.find((item) => pageMatchesPatterns(item.url, directive.url_patterns))
    ?? pages.find((item) => item.url.startsWith("http"))
    ?? null;
  if (!page) {
    await postProbeReport({
      apiBase,
      token: workerToken,
      packId: directive.pack_id,
      ok: false,
      results: directive.checklist.map((item) => ({
        key: item.key,
        css: item.css,
        found: false,
        error: "no_page",
      })),
    });
    return;
  }
  await page.page.bringToFront().catch(() => undefined);
  const probed = await probeSelectors(page.page, directive.checklist);
  const ok = await postProbeReport({
    apiBase,
    token: workerToken,
    packId: directive.pack_id,
    ok: probed.ok,
    pageUrl: page.url,
    results: probed.results,
  });
  log.info(`地标试跑 ${probed.ok ? "通过" : "未通过"}${ok ? "" : "（上报失败）"}`);
}

/** 环境变量不是正整数时用默认值，避免把轮询间隔配成 0 打满 CPU。 */
function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** 巡检间隔。不用定时器堆叠，上一轮没结束不会叠上下一轮。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface UploadBatch {
  platform: string;
  accountId?: string;
  items: IngressDraft[];
}

interface Round {
  chromeConnected: boolean;
  meituan: PageState;
  douyin: PageState;
  focus: "meituan" | "douyin" | "none";
  reason: string;
  uploads: UploadBatch[];
  detectedPlatforms: string[];
  unknownTabHosts: string[];
}
