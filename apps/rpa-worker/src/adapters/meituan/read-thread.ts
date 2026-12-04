/**
 * 读美团当前会话的气泡，或点开列表里的一位顾客。
 * 只点击会话行。不点输入框，不点发送。
 */
import type { Page } from "playwright";
import type { VisibleBubble } from "./transcript";

export async function readMeituanThread(page: Page): Promise<VisibleBubble[]> {
  return page.evaluate(readOpenThread).catch(() => []);
}

/** 按昵称点开一行。页面函数不能引用外面的变量，所以昵称从参数传进去。 */
export async function openMeituanSession(page: Page, name: string): Promise<boolean> {
  return page.evaluate(clickSessionName, name).catch(() => false);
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
    bubbles.push({ messageId, side, nickname, timeText, text, avatarUrl });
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
  const hit = items.find((element) => {
    const nickname = (element.querySelector("[class*='sessionNickname_'], [class*='Nickname']")?.textContent || "").trim();
    return nickname === target;
  });
  if (!hit) return false;
  (hit as HTMLElement).click();
  return true;
}
