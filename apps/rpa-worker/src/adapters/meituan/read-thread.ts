/**
 * 读美团当前会话的气泡，或点开列表里的一位顾客。
 * 只点击会话行。不点输入框，不点发送。
 * 读前会上滚若干次，尽量把当前屏以外的近期历史拉进 DOM。
 *
 * 注意：传给 page.evaluate 的函数必须自包含，不能引用模块里其它函数，
 * 否则 Playwright 序列化后浏览器端会 ReferenceError，表现为「DOM 0」。
 */
import type { Page } from "playwright";
import type { VisibleBubble } from "./transcript";

export async function readMeituanThread(page: Page): Promise<VisibleBubble[]> {
  let last: VisibleBubble[] = [];
  // 点开后气泡常晚几百毫秒才挂上 data-msg-id；空读时短重试。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (attempt > 0) await page.waitForTimeout(400);
    else await scrollThreadUp(page).catch(() => undefined);
    try {
      last = await page.evaluate(readOpenThread);
    } catch {
      last = [];
    }
    if (last.length > 0) return last;
    if (attempt === 0) {
      await page.waitForSelector("[data-msg-id]", { timeout: 2_500 }).catch(() => null);
    }
  }
  return last;
}

/** 按昵称点开一行。页面函数不能引用外面的变量，所以昵称从参数传进去。 */
export async function openMeituanSession(page: Page, name: string): Promise<boolean> {
  return page.evaluate(clickSessionName, name).catch(() => false);
}

/** 上滚消息区，触发懒加载，便于入库转人工前后的上下文。 */
async function scrollThreadUp(page: Page): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    const moved = await page
      .evaluate(() => {
        const candidates = Array.from(
          document.querySelectorAll("[class*='message'], [class*='Message'], [class*='chat'], [class*='Chat'], [class*='scroll']"),
        ) as HTMLElement[];
        const scroller = candidates.find((node) => {
          const style = window.getComputedStyle(node);
          const overflowY = style.overflowY;
          return (overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight + 40;
        });
        if (!scroller) return false;
        const before = scroller.scrollTop;
        scroller.scrollTop = Math.max(0, before - Math.max(240, scroller.clientHeight * 0.85));
        return scroller.scrollTop < before;
      })
      .catch(() => false);
    if (!moved) break;
    await page.waitForTimeout(280);
  }
}

/** 必须自包含：不能调用本文件其它函数。 */
function readOpenThread(): VisibleBubble[] {
  const nodes = Array.from(document.querySelectorAll("[data-msg-id]"));
  const bubbles: VisibleBubble[] = [];
  for (const element of nodes) {
    const messageId = element.getAttribute("data-msg-id") || "";
    if (!messageId || messageId.startsWith("sep_")) continue;
    const wrapper = element.classList.contains("message-wrapper")
      ? element
      : element.querySelector(".message-wrapper");
    if (!wrapper) continue;
    const side = wrapper.classList.contains("left-message")
      ? "left"
      : wrapper.classList.contains("right-message")
        ? "right"
        : "";
    if (side !== "left" && side !== "right") continue;
    const nicknameNode = wrapper.querySelector(".sender-nickname");
    let nickname = "";
    if (nicknameNode) {
      for (const child of Array.from(nicknameNode.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = (child.textContent || "").trim();
          if (text) {
            nickname = text.replace(/\d{1,2}:\d{2}(?::\d{2})?\s*$/u, "").trim() || text;
            break;
          }
        }
      }
      if (!nickname) {
        const raw = (nicknameNode.textContent || "").replace(/\s+/g, " ").trim();
        nickname = raw.replace(/\d{1,2}:\d{2}(?::\d{2})?\s*$/u, "").trim() || raw;
      }
    }
    const timeText = (wrapper.querySelector(".message-formattime")?.textContent || "").trim();
    const text = (element.querySelector("[data-card-content='true']")?.textContent || "").trim();
    const avatarUrl = (wrapper.querySelector("img") as HTMLImageElement | null)?.src || "";
    const imageSrcs = Array.from(element.querySelectorAll("img"))
      .map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src || "")
      .filter(Boolean);
    const mediaUrl =
      imageSrcs.find(
        (src) => src !== avatarUrl && !/\/avatar\//i.test(src) && /^https?:\/\//i.test(src),
      ) ?? "";
    bubbles.push({ messageId, side, nickname, timeText, text, avatarUrl, mediaUrl });
  }
  return bubbles;
}

function clickSessionName(name: string): boolean {
  const target = name.trim();
  if (!target) return false;
  const items = Array.from(document.querySelectorAll('[class*="sessionItem_"]')).filter((element) => {
    const className = String(element.className || "");
    return /sessionItem_[A-Za-z0-9_-]+/.test(className) && !/sessionItemWrapper/.test(className);
  });
  const matches = items.filter((element) => {
    const nickname = (element.querySelector("[class*='sessionNickname_'], [class*='Nickname']")?.textContent || "").trim();
    const lines = (element.textContent || "").split(/\n/).map((line) => line.trim()).filter(Boolean);
    const label = nickname || lines[0] || "";
    return label === target;
  });
  const hit =
    matches.find((element) => /待回复|未回复|超时未回|等待回复/.test(element.textContent || "")) || matches[0];
  if (!hit) return false;
  (hit as HTMLElement).click();
  return true;
}
