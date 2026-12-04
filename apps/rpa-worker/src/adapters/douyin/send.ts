/**
 * 抖音来客发送。只在云端 auto_send=true 且白名单自测时由巡检调用。
 * 先点开会话卡，再填输入框、点发送，最后用右侧气泡确认。
 * 未打开会话前没有输入框是正常的，不能当成「被拦截」。
 */
import type { Page } from "playwright";
import { openDouyinSession, readDouyinThread } from "./read-thread";

export async function sendDouyinReply(
  page: Page,
  input: { nickname: string; text: string },
): Promise<{ result: "sent" | "not_sent" | "uncertain"; bubbleSeen: boolean }> {
  const nickname = input.nickname.trim();
  const text = input.text.trim();
  if (!nickname || !text) return { result: "not_sent", bubbleSeen: false };

  // 「只看未回复」勾上后，刚回过的人会从列表消失；发送前若找不到卡，先临时取消勾选。
  let opened = await openDouyinSession(page, nickname);
  if (!opened) {
    await setUnrepliedFilter(page, false);
    await sleep(400);
    opened = await openDouyinSession(page, nickname);
  }
  if (!opened) return { result: "not_sent", bubbleSeen: false };
  await sleep(700);

  if (await page.evaluate(looksHeldByOther).catch(() => false)) {
    return { result: "not_sent", bubbleSeen: false };
  }

  const filled = await fillComposer(page, text);
  if (!filled) return { result: "not_sent", bubbleSeen: false };

  const clicked = await clickSend(page);
  if (!clicked) return { result: "not_sent", bubbleSeen: false };

  await sleep(1000);
  const thread = await readDouyinThread(page);
  const needle = normalize(text).slice(0, 40);
  const bubbleSeen = thread.bubbles.some(
    (bubble) => bubble.side === "right" && normalize(bubble.text).includes(needle),
  );
  return { result: bubbleSeen ? "sent" : "uncertain", bubbleSeen };
}

function looksHeldByOther(): boolean {
  const text = (document.body?.innerText || "").slice(0, 2500);
  return /其他客服接待|已被其他客服|正在被接待|当前无法回复/.test(text);
}

/** 按目标勾选或取消「只看未回复」。已是目标状态则不点，避免开关点反。 */
async function setUnrepliedFilter(page: Page, wantOn: boolean): Promise<void> {
  await page
    .evaluate((on) => {
      const label = Array.from(document.querySelectorAll("label")).find((el) =>
        /只看未回复/.test((el.textContent || "").replace(/\s+/g, "")),
      );
      if (!label) return;
      const input = label.querySelector("input[type='checkbox']") as HTMLInputElement | null;
      const checked = Boolean(input?.checked) || /\bchecked\b/i.test(String(label.className || ""));
      if (checked === on) return;
      (input || label).click();
    }, wantOn)
    .catch(() => undefined);
}

async function fillComposer(page: Page, text: string): Promise<boolean> {
  return page
    .evaluate((value) => {
      const boxes = Array.from(document.querySelectorAll("textarea, [contenteditable='true']")).filter((element) => {
        const hint = `${element.getAttribute("placeholder") || ""} ${element.getAttribute("aria-label") || ""}`;
        if (/搜索/.test(hint)) return false;
        const box = (element as HTMLElement).getBoundingClientRect();
        return box.width > 80 && box.height > 20;
      });
      const box = boxes[boxes.length - 1] as HTMLElement | undefined;
      if (!box) return false;
      box.focus();
      if (box instanceof HTMLTextAreaElement) {
        const proto = window.HTMLTextAreaElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(box, value);
        else box.value = value;
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.dispatchEvent(new Event("change", { bubbles: true }));
        return box.value === value || box.value.includes(value.slice(0, 8));
      }
      box.textContent = value;
      box.dispatchEvent(new InputEvent("input", { bubbles: true, data: value }));
      const written = (box.innerText || box.textContent || "").replace(/\s+/g, "");
      return written.includes(value.replace(/\s+/g, "").slice(0, 8));
    }, text)
    .catch(() => false);
}

async function clickSend(page: Page): Promise<boolean> {
  const clicked = await page
    .evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const byText = buttons.find((button) => (button.innerText || "").replace(/\s+/g, "") === "发送");
      const primary = buttons.find((button) => /life-im-pc-btn-type-primary/.test(String(button.className || "")));
      const send = byText || primary;
      if (!send) return false;
      if (send.disabled || /disabled/.test(String(send.className || ""))) return false;
      send.click();
      return true;
    })
    .catch(() => false);
  if (clicked) return true;
  // placeholder 写明按 Enter 发送；按钮点不到时退回回车。
  await page.keyboard.press("Enter").catch(() => undefined);
  return true;
}

function normalize(value: string): string {
  return value.replace(/\s+/g, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
