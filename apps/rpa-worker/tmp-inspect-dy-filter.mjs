import { chromium } from "playwright";

const browser = await chromium.connectOverCDP("http://127.0.0.1:18800");
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("life.douyin.com/cs"));
if (!page) {
  console.log("no douyin page");
  process.exit(0);
}
const info = await page.evaluate(() => {
  const labels = Array.from(document.querySelectorAll("label")).filter((el) =>
    /只看未回复/.test(el.textContent || ""),
  );
  return labels.map((label) => {
    const input = label.querySelector("input[type='checkbox']") || label.querySelector("input");
    const cls = String(label.className || "");
    return {
      labelClass: cls.slice(0, 120),
      checkedAttr: input ? Boolean(input.checked) : null,
      inputClass: input ? String(input.className || "").slice(0, 120) : null,
      ariaChecked: label.getAttribute("aria-checked") || input?.getAttribute("aria-checked") || null,
      hasCheckedClass: /checked|active|selected/i.test(cls + " " + String(input?.className || "")),
      html: label.outerHTML.slice(0, 500),
    };
  });
});
const tabs = await page.evaluate(() => {
  return Array.from(document.querySelectorAll("span,div,button")).filter((el) => {
    const t = (el.textContent || "").replace(/\s+/g, "");
    return t === "当前咨询" || t === "历史咨询";
  }).map((el) => ({
    text: (el.textContent || "").trim(),
    className: String(el.className || "").slice(0, 160),
    selected: /checked|active|selected|fill|primary/i.test(String(el.className || "")),
  })).slice(0, 10);
});
console.log(JSON.stringify({ info, tabs }, null, 2));
