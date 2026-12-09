/**
 * 读抖音当前选中会话的气泡，或点开列表里的一位顾客。
 * 只点击会话卡。不点输入框，不点发送。
 */
import type { Page } from "playwright";
import type { DouyinBubble } from "./transcript";

export interface DouyinThread {
  customer: string;
  bubbles: DouyinBubble[];
}

export async function readDouyinThread(page: Page): Promise<DouyinThread> {
  return page.evaluate(readOpenThread).catch(() => ({ customer: "", bubbles: [] }));
}

/** 按昵称点开一张会话卡。页面函数不能引用外面的变量，所以昵称从参数传进去。 */
export async function openDouyinSession(page: Page, name: string): Promise<boolean> {
  return page.evaluate(clickCardName, name).catch(() => false);
}

function readOpenThread(): DouyinThread {
  const active = Array.from(document.querySelectorAll("[class*='contactCard']")).find((card) =>
    String(card.className).includes("selected"),
  );
  const customer = (active?.querySelector("[class*='uname']")?.textContent || "").trim();
  const nodes = Array.from(document.querySelectorAll(".chatd-message")).filter((element) => {
    if (!/chatd-message--(left|right)/.test(String(element.className))) return false;
    return !element.parentElement?.closest(".chatd-message");
  });
  let lastTime = "";
  const bubbles: DouyinBubble[] = [];
  for (const element of nodes) {
    const timeText = (element.querySelector("time")?.textContent || "").trim();
    if (timeText) lastTime = timeText;
    const side = String(element.className).includes("chatd-message--right") ? "right" : "left";
    const messageNode = element.querySelector(".chatd-message-body-info-message, [class*='body-info-message']");
    let text = (messageNode?.textContent || "").trim();
    if (!text) {
      const info = element.querySelector(".chatd-message-body-info");
      const staff = (info?.querySelector(".chatd-message-userName")?.textContent || "").trim();
      const raw = info instanceof HTMLElement ? info.innerText : info?.textContent || "";
      text = raw.replace(staff, "").trim();
    }
    const imageSrcs = Array.from(element.querySelectorAll("img"))
      .map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src || "")
      .filter(Boolean);
    let mediaUrl = "";
    for (const raw of imageSrcs) {
      const src = raw.trim();
      if (!src || src.startsWith("data:")) continue;
      if (/avatar|head|profile/i.test(src)) continue;
      if (!/^https?:\/\//i.test(src)) continue;
      mediaUrl = src;
      break;
    }
    bubbles.push({ side, text, timeText: timeText || lastTime, mediaUrl });
  }
  return { customer, bubbles };
}

function clickCardName(name: string): boolean {
  const label = Array.from(document.querySelectorAll("[class*='uname']")).find((element) =>
    (element.textContent || "").trim() === name,
  );
  const card = label?.closest("[class*='contactCard']");
  if (!card) return false;
  (card as HTMLElement).click();
  return true;
}
