/**
 * 美团经营宝发送。只在云端 auto_send=true 且白名单自测时由巡检调用。
 * 先点开会话，再填输入框、点发送，最后用右侧气泡确认。
 */
import type { Page } from "playwright";
import { openMeituanSession, readMeituanThread } from "./read-thread";

export async function sendMeituanReply(
  page: Page,
  input: { nickname: string; text: string },
): Promise<{ result: "sent" | "not_sent" | "uncertain"; bubbleSeen: boolean }> {
  const nickname = input.nickname.trim();
  const text = input.text.trim();
  if (!nickname || !text) return { result: "not_sent", bubbleSeen: false };

  const opened = await openMeituanSession(page, nickname);
  if (!opened) return { result: "not_sent", bubbleSeen: false };
  await sleep(500);
  await dismissOverlays(page);

  const filled = await fillComposer(page, text);
  if (!filled) return { result: "not_sent", bubbleSeen: false };

  const clicked = await clickSend(page);
  if (!clicked) return { result: "not_sent", bubbleSeen: false };

  await sleep(900);
  const bubbles = await readMeituanThread(page);
  const needle = normalize(text).slice(0, 40);
  const bubbleSeen = bubbles.some(
    (bubble) => bubble.side === "right" && normalize(bubble.text).includes(needle),
  );
  return { result: bubbleSeen ? "sent" : "uncertain", bubbleSeen };
}

async function dismissOverlays(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("button, [role='button'], span, div"));
      for (const node of nodes) {
        const label = (node.textContent || "").replace(/\s+/g, "");
        if (label === "关闭" || label === "我知道了" || label.includes("智能推荐")) {
          const box = (node as HTMLElement).getBoundingClientRect();
          if (box.width > 0 && box.height > 0 && box.width < 200) {
            (node as HTMLElement).click();
          }
        }
      }
    })
    .catch(() => undefined);
}

async function fillComposer(page: Page, text: string): Promise<boolean> {
  return page
    .evaluate((value) => {
      const box = document.querySelector('textarea[placeholder*="回复顾客"]') as HTMLTextAreaElement | null;
      if (!box) return false;
      box.focus();
      const proto = window.HTMLTextAreaElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(box, value);
      else box.value = value;
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
      return box.value === value || box.value.includes(value.slice(0, 8));
    }, text)
    .catch(() => false);
}

async function clickSend(page: Page): Promise<boolean> {
  return page
    .evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const send = buttons.find((button) => (button.innerText || "").trim() === "发送");
      if (!send) return false;
      if (send.disabled || /disabled/.test(String(send.className || ""))) return false;
      send.click();
      return true;
    })
    .catch(() => false);
}

function normalize(value: string): string {
  return value.replace(/\s+/g, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
