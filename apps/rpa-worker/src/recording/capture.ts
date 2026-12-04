/**
 * 在页面上挂一次性点击采集：生成尽量稳定的 CSS 选择器。
 * 不执行业务点击后果之外的逻辑；采集后移除监听。
 */
import type { Page } from "playwright";

export interface CapturedElement {
  css: string;
  tag: string;
  text_sample: string;
  page_url: string;
}

const CAPTURE_SCRIPT = `(() => {
  if (window.__aicRecordingArmed) return;
  window.__aicRecordingArmed = true;
  window.__aicRecordingResult = null;
  const banner = document.createElement("div");
  banner.id = "__aic_recording_banner";
  banner.textContent = "录制中：请点击目标元素";
  banner.setAttribute("style", "position:fixed;z-index:2147483647;left:0;right:0;top:0;padding:10px 16px;background:#b42318;color:#fff;font:14px/1.4 sans-serif;text-align:center;");
  document.documentElement.appendChild(banner);

  function cssPath(el) {
    if (!(el instanceof Element)) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    const testId = el.getAttribute("data-testid") || el.getAttribute("data-test");
    if (testId) return "[data-testid=" + JSON.stringify(testId) + "]";
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 6) {
      let part = node.tagName.toLowerCase();
      if (node.classList && node.classList.length) {
        const cls = Array.from(node.classList)
          .filter((c) => c && c.length < 40 && !/^[0-9]/.test(c) && !/hover|active|focus/.test(c))
          .slice(0, 2);
        if (cls.length) part += "." + cls.map((c) => CSS.escape(c)).join(".");
      }
      const parent = node.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((ch) => ch.tagName === node.tagName);
        if (siblings.length > 1) {
          const index = siblings.indexOf(node) + 1;
          part += ":nth-of-type(" + index + ")";
        }
      }
      parts.unshift(part);
      if (node.id || (node.getAttribute && (node.getAttribute("data-testid") || node.getAttribute("data-test")))) break;
      node = parent;
    }
    return parts.join(" > ");
  }

  function onClick(event) {
    event.preventDefault();
    event.stopPropagation();
    const el = event.target;
    if (!(el instanceof Element) || el.id === "__aic_recording_banner") return;
    const text = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    window.__aicRecordingResult = {
      css: cssPath(el),
      tag: el.tagName.toLowerCase(),
      text_sample: text,
      page_url: location.href,
    };
    window.__aicRecordingArmed = false;
    document.removeEventListener("click", onClick, true);
    banner.remove();
  }
  document.addEventListener("click", onClick, true);
})()`;

/** 在指定页等待用户点击一次，返回选择器。超时返回 null。 */
export async function captureOneClick(page: Page, timeoutMs = 120_000): Promise<CapturedElement | null> {
  await page.evaluate(CAPTURE_SCRIPT).catch(() => undefined);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const hit = await page
      .evaluate(() => {
        const result = (window as unknown as { __aicRecordingResult?: CapturedElement | null }).__aicRecordingResult;
        if (!result) return null;
        (window as unknown as { __aicRecordingResult?: CapturedElement | null }).__aicRecordingResult = null;
        return result;
      })
      .catch(() => null);
    if (hit?.css) return hit;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  await page
    .evaluate(() => {
      (window as unknown as { __aicRecordingArmed?: boolean }).__aicRecordingArmed = false;
      document.getElementById("__aic_recording_banner")?.remove();
    })
    .catch(() => undefined);
  return null;
}

/** 按 checklist 检查选择器是否能在当前页命中。 */
export async function probeSelectors(
  page: Page,
  checklist: { key: string; css: string; required: boolean }[],
): Promise<{ ok: boolean; results: { key: string; css: string; found: boolean; count: number; error?: string }[] }> {
  const results = [];
  for (const item of checklist) {
    try {
      const count = await page.locator(item.css).count();
      results.push({ key: item.key, css: item.css, found: count > 0, count });
    } catch (error) {
      results.push({
        key: item.key,
        css: item.css,
        found: false,
        count: 0,
        error: error instanceof Error ? error.message.slice(0, 120) : "probe_failed",
      });
    }
  }
  const ok = checklist.every((item) => {
    if (!item.required) return true;
    return results.some((row) => row.key === item.key && row.found);
  });
  return { ok, results };
}

export function pageMatchesPatterns(url: string, patterns: string[]): boolean {
  if (!patterns.length) return true;
  const lower = url.toLowerCase();
  return patterns.some((pattern) => lower.includes(pattern.toLowerCase()));
}
