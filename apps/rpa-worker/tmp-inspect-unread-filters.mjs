import { chromium } from "playwright";

const browser = await chromium.connectOverCDP("http://127.0.0.1:18800");
const pages = browser.contexts().flatMap((c) => c.pages());
const out = [];
for (const page of pages) {
  const url = page.url();
  if (!/life\.douyin\.com|srimworkbench|dzim-main/.test(url)) continue;
  const info = await page
    .evaluate(() => {
      const texts = Array.from(
        document.querySelectorAll("a,button,[role='button'],[role='tab'],label,span,div"),
      )
        .map((el) => ({
          t: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
          c: String(el.className || "").slice(0, 80),
          tag: el.tagName,
          aria: el.getAttribute("aria-pressed") || el.getAttribute("aria-selected") || "",
        }))
        .filter((x) => x.t && /未读|未回复|只看|当前咨询|历史咨询|全部|待回复/.test(x.t) && x.t.length < 30)
        .slice(0, 60);
      const uniq = [];
      const seen = new Set();
      for (const x of texts) {
        const k = `${x.t}|${x.c.slice(0, 20)}|${x.aria}`;
        if (seen.has(k)) continue;
        seen.add(k);
        uniq.push(x);
      }

      const meituanUnread = Array.from(document.querySelectorAll('[class*="sessionItem_"]'))
        .map((element) => {
          const className = String(element.className || "");
          if (!/sessionItem_[A-Za-z0-9_-]+/.test(className) || /sessionItemWrapper/.test(className)) return null;
          const nickname = (element.querySelector("[class*='sessionNickname_'], [class*='Nickname']")?.textContent || "").trim();
          const lines = (element.textContent || "").split(/\n/).map((line) => line.trim()).filter(Boolean);
          const name = nickname || lines[0] || "";
          const summary = (element.querySelector("[class*='summaryText_']")?.textContent || "").trim();
          const pendingReply = /待回复|未回复|超时未回|等待回复/.test(lines.join("\n"));
          const badge = element.querySelector("[class*='unreadBadge'], [class*='Unread'], [class*='badge-text'], [class*='mtd-badge-text']");
          const badgeNumber = Number.parseInt((badge?.textContent || "").trim(), 10);
          let unread = badge && Number.isFinite(badgeNumber) && badgeNumber > 0 ? badgeNumber : 0;
          if (!unread && /^\d{1,3}$/.test(summary)) unread = Number.parseInt(summary, 10) || 0;
          if (!unread && pendingReply) unread = 1;
          if (!name || (!unread && !pendingReply)) return null;
          return { name, unread, pendingReply, summary: summary.slice(0, 40), lines: lines.slice(0, 6) };
        })
        .filter(Boolean);

      const douyinCards = Array.from(document.querySelectorAll("[class*='contactCard'], [class*='ContactCard']"))
        .filter((card) => !card.querySelector("[class*='contactCard'], [class*='ContactCard']"))
        .map((card) => ({
          uname: (card.querySelector("[class*='uname']")?.textContent || "").trim(),
          raw: (card.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
          badge: (card.querySelector("sup, [class*='badge'], [class*='unread'], [class*='Badge']")?.textContent || "").trim(),
          selected: /selected/i.test(String(card.className || "")),
        }))
        .slice(0, 20);

      return {
        title: document.title,
        bodyHead: (document.body?.innerText || "").slice(0, 800),
        filters: uniq,
        meituanUnread,
        douyinCards,
      };
    })
    .catch((e) => ({ error: String(e) }));
  out.push({ url: url.slice(0, 140), info });
}
console.log(JSON.stringify(out, null, 2));
// detach only; do not browser.close()
