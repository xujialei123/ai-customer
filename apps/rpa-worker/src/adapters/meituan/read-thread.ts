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

export async function readMeituanThread(
  page: Page,
  options?: { scrollHistory?: boolean },
): Promise<VisibleBubble[]> {
  const scrollHistory = options?.scrollHistory !== false;
  let last: VisibleBubble[] = [];
  // 点开后气泡常晚几百毫秒才挂上 data-msg-id；空读时短重试。
  // 另有待回复要切人时可不翻历史，少耗约 2 秒。
  const attempts = scrollHistory ? 6 : 3;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await page.waitForTimeout(400);
    else if (scrollHistory) await scrollThreadUp(page).catch(() => undefined);
    try {
      last = await page.evaluate(readOpenThread);
    } catch {
      last = [];
    }
    if (last.length > 0) return last;
    if (attempt === 0) {
      await page
        .waitForSelector("[data-msg-id], [data-message-id]", { timeout: scrollHistory ? 2_500 : 1_200 })
        .catch(() => null);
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
  // 经营宝文本气泡常用 data-msg-id；图片表情常见 data-message-id。
  const nodes = Array.from(document.querySelectorAll("[data-msg-id], [data-message-id]"));
  const bubbles: VisibleBubble[] = [];
  const seenIds = new Set<string>();
  for (const element of nodes) {
    const messageId =
      element.getAttribute("data-msg-id")
      || element.getAttribute("data-message-id")
      || "";
    if (!messageId || messageId.startsWith("sep_") || seenIds.has(messageId)) continue;
    seenIds.add(messageId);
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
    const card = element.querySelector("[data-card-content='true']") as HTMLElement | null;
    let text = (card?.textContent || "").trim();
    const avatarUrl = (wrapper.querySelector(".sender-avatar img") as HTMLImageElement | null)?.src
      || (wrapper.querySelector("img") as HTMLImageElement | null)?.src
      || "";
    const contentImgs = Array.from(
      (card || element).querySelectorAll("img"),
    ) as HTMLImageElement[];
    const imageSrcs = contentImgs
      .map((img) => img.currentSrc || img.src || "")
      .filter(Boolean);
    // 图片表情：.im-card_emotion-message-content 用 background-image，不是 <img>。
    const emotion = (card || element).querySelector(
      ".im-card_emotion-message-content, [class*='emotion-message-content'], [class*='Emotion-message-content']",
    ) as HTMLElement | null;
    let mediaUrl = "";
    if (emotion) {
      const title = (emotion.getAttribute("title") || emotion.getAttribute("aria-label") || "").trim();
      if (!text && title) text = title === "图片表情" ? "【表情】" : title;
      const bg = emotion.style?.backgroundImage || window.getComputedStyle(emotion).backgroundImage || "";
      const matched = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
      if (matched?.[1]) mediaUrl = matched[1];
      if (!text) text = "【表情】";
    }
    if (!text) {
      for (const img of contentImgs) {
        const label = (img.getAttribute("alt") || img.getAttribute("title") || img.getAttribute("aria-label") || "").trim();
        if (label && label !== nickname && label !== "头像" && !/^https?:\/\//i.test(label)) {
          text = label;
          break;
        }
      }
    }
    if (!mediaUrl) {
      mediaUrl =
        imageSrcs.find(
          (src) => src !== avatarUrl && !/\/avatar\//i.test(src) && !/cus_header/i.test(src) && /^https?:\/\//i.test(src) && !src.startsWith("data:"),
        ) ?? "";
    }
    if (!mediaUrl) {
      for (const img of contentImgs) {
        const lazy =
          img.getAttribute("data-src")
          || img.getAttribute("data-original")
          || img.getAttribute("data-url")
          || "";
        if (lazy && lazy !== avatarUrl && /^https?:\/\//i.test(lazy) && !/\/avatar\//i.test(lazy)) {
          mediaUrl = lazy;
          break;
        }
      }
    }
    if (!text && !mediaUrl) {
      const blob = `${element.className || ""} ${card?.className || ""} ${(card || element).innerHTML || ""}`;
      if (/sticker|emoji|emotion|gif|表情|贴纸/i.test(blob)) {
        text = "【表情】";
      }
    }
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
