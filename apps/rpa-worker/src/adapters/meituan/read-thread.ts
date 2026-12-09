/**
 * 读美团当前会话的气泡，或点开列表里的一位顾客。
 * 只点击会话行。不点输入框，不点发送。
 * 读前会上滚若干次，尽量把当前屏以外的近期历史拉进 DOM。
 */
import type { Page } from "playwright";
import type { VisibleBubble } from "./transcript";

export async function readMeituanThread(page: Page): Promise<VisibleBubble[]> {
  await scrollThreadUp(page).catch(() => undefined);
  return page.evaluate(readOpenThread).catch(() => []);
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

function readOpenThread(): VisibleBubble[] {
  const nodes = Array.from(document.querySelectorAll("[data-msg-id]"));
  const bubbles: VisibleBubble[] = [];
  for (const element of nodes) {
    const messageId = element.getAttribute("data-msg-id") || "";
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
    const nickname = (nicknameNode?.childNodes[0]?.textContent || "").trim();
    const timeText = (wrapper.querySelector(".message-formattime")?.textContent || "").trim();
    const text = (element.querySelector("[data-card-content='true']")?.textContent || "").trim();
    const avatarUrl = (wrapper.querySelector("img") as HTMLImageElement | null)?.src || "";
    const imageSrcs = Array.from(element.querySelectorAll("img"))
      .map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src || "")
      .filter(Boolean);
    const mediaUrl = pickContentImage(imageSrcs, avatarUrl);
    bubbles.push({ messageId, side, nickname, timeText, text, avatarUrl, mediaUrl });
  }
  return bubbles;
}

/** 页面 evaluate 内不能引用外部模块，规则与 pickBubbleMediaUrl 保持一致。 */
function pickContentImage(imageSrcs: string[], avatarUrl: string): string {
  const avatar = (avatarUrl || "").trim();
  for (const raw of imageSrcs) {
    const src = raw.trim();
    if (!src || src.startsWith("data:")) continue;
    if (avatar && src === avatar) continue;
    if (/\/avatar\//i.test(src)) continue;
    if (!/^https?:\/\//i.test(src)) continue;
    return src;
  }
  return "";
}

function clickSessionName(name: string): boolean {
  const target = name.trim();
  if (!target) return false;
  const items = Array.from(document.querySelectorAll('[class*="sessionItem_"]')).filter((element) => {
    const className = String(element.className || "");
    return /sessionItem_[A-Za-z0-9_-]+/.test(className) && !/sessionItemWrapper/.test(className);
  });
  // 与列表解析一致：优先昵称节点。同名多行时优先点「待回复」那一行（经营宝常拆活跃+历史）。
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
