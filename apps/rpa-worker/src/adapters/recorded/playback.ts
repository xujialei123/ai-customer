/**
 * 用已发布选择器包做只读巡检（及白名单自动发送）。
 * 选择器来自管理端录制，禁止执行数据库里的脚本。
 */
import type { Page } from "playwright";
import type { SelectorPackDocument } from "@aic/contracts";
import type { RecordedBubble } from "./transcript";

export async function readRecordedSessionNames(page: Page, pack: SelectorPackDocument): Promise<string[]> {
  const itemCss = pack.slots.session_item?.css;
  if (!itemCss) return [];
  return page
    .evaluate((css) => {
      const nodes = Array.from(document.querySelectorAll(css));
      const names: string[] = [];
      for (const node of nodes) {
        const text = (node.textContent || "").replace(/\s+/g, " ").trim();
        if (!text) continue;
        const name = text.split(" ")[0]?.slice(0, 40) ?? "";
        if (name) names.push(name);
      }
      return names.slice(0, 40);
    }, itemCss)
    .catch(() => []);
}

export async function openRecordedSession(
  page: Page,
  pack: SelectorPackDocument,
  nickname: string,
): Promise<boolean> {
  const itemCss = pack.slots.session_item?.css;
  if (!itemCss || !nickname.trim()) return false;
  return page
    .evaluate(
      ({ css, name }) => {
        const nodes = Array.from(document.querySelectorAll(css));
        const target = nodes.find((node) => {
          const text = (node.textContent || "").replace(/\s+/g, " ").trim();
          return text === name || text.startsWith(name) || text.includes(name);
        });
        if (!target) return false;
        (target as HTMLElement).click();
        return true;
      },
      { css: itemCss, name: nickname.trim() },
    )
    .catch(() => false);
}

export async function readRecordedThread(page: Page, pack: SelectorPackDocument): Promise<RecordedBubble[]> {
  const inbound = pack.slots.inbound_bubble?.css;
  const outbound = pack.slots.outbound_bubble?.css;
  const listCss = pack.slots.message_list?.css;
  if (inbound || outbound) {
    return page
      .evaluate(
        ({ inCss, outCss }) => {
          const bubbles: { side: "left" | "right" | "unknown"; text: string }[] = [];
          if (inCss) {
            for (const node of Array.from(document.querySelectorAll(inCss))) {
              const text = (node.textContent || "").replace(/\s+/g, " ").trim();
              if (text) bubbles.push({ side: "left", text: text.slice(0, 2000) });
            }
          }
          if (outCss) {
            for (const node of Array.from(document.querySelectorAll(outCss))) {
              const text = (node.textContent || "").replace(/\s+/g, " ").trim();
              if (text) bubbles.push({ side: "right", text: text.slice(0, 2000) });
            }
          }
          return bubbles.slice(0, 80);
        },
        { inCss: inbound ?? "", outCss: outbound ?? "" },
      )
      .catch(() => []);
  }
  if (!listCss) return [];
  return page
    .evaluate((css) => {
      const root = document.querySelector(css);
      if (!root) return [];
      const children = Array.from(root.querySelectorAll("div, li, p, span")).filter((node) => {
        const text = (node.textContent || "").replace(/\s+/g, " ").trim();
        return text.length >= 1 && text.length <= 500 && (node as HTMLElement).children.length <= 3;
      });
      return children.slice(-40).map((node) => ({
        side: "unknown" as const,
        text: (node.textContent || "").replace(/\s+/g, " ").trim().slice(0, 2000),
      }));
    }, listCss)
    .catch(() => []);
}

/** 白名单自动发送：填录制到的输入框并点发送按钮。 */
export async function sendRecordedReply(
  page: Page,
  pack: SelectorPackDocument,
  input: { nickname: string; text: string },
): Promise<{ result: "sent" | "not_sent" | "uncertain"; bubbleSeen: boolean }> {
  const nickname = input.nickname.trim();
  const text = input.text.trim();
  if (!nickname || !text) return { result: "not_sent", bubbleSeen: false };
  const opened = await openRecordedSession(page, pack, nickname);
  if (!opened) return { result: "not_sent", bubbleSeen: false };
  await sleep(400);
  const composerCss = pack.slots.composer?.css;
  const sendCss = pack.slots.send_button?.css;
  if (!composerCss || !sendCss) return { result: "not_sent", bubbleSeen: false };
  const filled = await page
    .evaluate(
      ({ css, value }) => {
        const el = document.querySelector(css) as HTMLElement | null;
        if (!el) return false;
        el.focus();
        if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter) setter.call(el, value);
          else el.value = value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          return el.value.includes(value.slice(0, 8));
        }
        if (el.isContentEditable) {
          el.textContent = value;
          el.dispatchEvent(new InputEvent("input", { bubbles: true }));
          return (el.textContent || "").includes(value.slice(0, 8));
        }
        return false;
      },
      { css: composerCss, value: text },
    )
    .catch(() => false);
  if (!filled) return { result: "not_sent", bubbleSeen: false };
  const clicked = await page
    .evaluate((css) => {
      const el = document.querySelector(css) as HTMLElement | null;
      if (!el) return false;
      el.click();
      return true;
    }, sendCss)
    .catch(() => false);
  if (!clicked) return { result: "not_sent", bubbleSeen: false };
  await sleep(900);
  const bubbles = await readRecordedThread(page, pack);
  const needle = text.replace(/\s+/g, " ").trim().slice(0, 40);
  const bubbleSeen = bubbles.some(
    (bubble) => bubble.side !== "left" && bubble.text.replace(/\s+/g, " ").includes(needle),
  );
  return { result: bubbleSeen ? "sent" : "uncertain", bubbleSeen };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
