import { chromium } from "playwright";

const browser = await chromium.connectOverCDP("http://127.0.0.1:18800");
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("life.douyin.com/cs"));
if (!page) {
  console.log("no douyin");
  process.exit(0);
}
const info = await page.evaluate(() => {
  const label = Array.from(document.querySelectorAll("label")).find((el) =>
    /只看未回复/.test(el.textContent || ""),
  );
  const input = label?.querySelector("input[type='checkbox']");
  const current = Array.from(document.querySelectorAll("span")).find((el) => {
    const text = (el.textContent || "").replace(/\s+/g, "");
    return text === "当前咨询" && el.childElementCount === 0;
  });
  const cards = Array.from(document.querySelectorAll("[class*='contactCard'], [class*='ContactCard']"))
    .filter((card) => !card.querySelector("[class*='contactCard'], [class*='ContactCard']"))
    .map((card) => (card.querySelector("[class*='uname']")?.textContent || "").trim())
    .filter(Boolean)
    .slice(0, 10);
  return {
    unrepliedChecked: Boolean(input && "checked" in input && input.checked),
    currentSelected: current ? /\btag-checked\b|life-im-pc-tag-checked/.test(String(current.className || "")) : false,
    cards,
  };
});
console.log(JSON.stringify(info, null, 2));
