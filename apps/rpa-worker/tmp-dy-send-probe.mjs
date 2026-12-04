import { chromium } from "playwright";

const browser = await chromium.connectOverCDP("http://127.0.0.1:18800");
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("life.douyin.com/cs"));
if (!page) {
  console.log(JSON.stringify({ error: "no douyin page" }));
  process.exit(0);
}

const before = await page.evaluate(() => {
  const text = (document.body?.innerText || "").slice(0, 1200);
  const boxes = Array.from(document.querySelectorAll("textarea, [contenteditable='true']")).map((el) => ({
    tag: el.tagName,
    placeholder: el.getAttribute("placeholder") || "",
    aria: el.getAttribute("aria-label") || "",
    className: String(el.className || "").slice(0, 80),
    rect: (() => {
      const b = el.getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.top) };
    })(),
    disabled: "disabled" in el ? Boolean(el.disabled) : false,
  }));
  const buttons = Array.from(document.querySelectorAll("button")).map((b) => ({
    text: (b.innerText || "").replace(/\s+/g, "").slice(0, 20),
    className: String(b.className || "").slice(0, 80),
    disabled: b.disabled,
  })).filter((b) => /发送|Send|primary/.test(b.text + b.className)).slice(0, 10);
  const names = Array.from(document.querySelectorAll("[class*='uname']")).map((el) => (el.textContent || "").trim()).slice(0, 10);
  const selected = Array.from(document.querySelectorAll("[class*='contactCard']"))
    .filter((c) => String(c.className).includes("selected"))
    .map((c) => (c.querySelector("[class*='uname']")?.textContent || "").trim());
  return {
    blocked: /其他客服接待|已被其他客服|正在被接待|当前无法回复/.test(text),
    hint: text.includes("请从左侧列表选择一个用户开始聊天"),
    names,
    selected,
    boxes,
    buttons,
  };
});
console.log(JSON.stringify({ step: "before", ...before }, null, 2));

const nick = "徐😏😏";
const opened = await page.evaluate((name) => {
  const label = Array.from(document.querySelectorAll("[class*='uname']")).find((el) => (el.textContent || "").trim() === name);
  const card = label?.closest("[class*='contactCard']");
  if (!card) return { ok: false, foundNames: Array.from(document.querySelectorAll("[class*='uname']")).map((el) => (el.textContent || "").trim()) };
  card.click();
  return { ok: true, foundNames: [] };
}, nick);
console.log(JSON.stringify({ step: "open", opened }, null, 2));
await new Promise((r) => setTimeout(r, 800));

const afterOpen = await page.evaluate(() => {
  const text = (document.body?.innerText || "").slice(0, 1500);
  const boxes = Array.from(document.querySelectorAll("textarea, [contenteditable='true']")).filter((el) => {
    const hint = `${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""}`;
    return !/搜索/.test(hint);
  }).map((el) => ({
    tag: el.tagName,
    placeholder: el.getAttribute("placeholder") || "",
    className: String(el.className || "").slice(0, 100),
    rect: (() => {
      const b = el.getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.top) };
    })(),
  }));
  return {
    blocked: /其他客服接待|已被其他客服|正在被接待|当前无法回复/.test(text),
    noComposerHint: /请从左侧列表选择一个用户开始聊天/.test(text),
    boxes,
    snippet: text.slice(0, 400),
  };
});
console.log(JSON.stringify({ step: "afterOpen", ...afterOpen }, null, 2));
