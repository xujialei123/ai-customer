/**
 * 边端一键换长期令牌并写入 .env。
 *
 *   node scripts/edge-enroll.mjs --api http://主机:端口 --token <注册令牌>
 *
 * 安装包场景优先写 EDGE_HOME\.env；开发仓库场景写脚本上两级目录的 .env。
 * 管理端签发的是一次性注册令牌；成功后换成 EDGE_WORKER_TOKEN 才能反复启动。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const home = (process.env.EDGE_HOME || "").trim();
const root = home || scriptRoot;
const args = parseArgs(process.argv.slice(2));

const apiBase = (args.api || process.env.EDGE_API_BASE || "").replace(/\/$/, "");
const registrationToken = args.token || process.env.EDGE_REGISTRATION_TOKEN || "";

if (!apiBase) {
  console.error("请提供云端地址：--api http://主机:端口");
  process.exit(1);
}
if (!registrationToken || registrationToken.length < 20) {
  console.error("请提供管理端签发的注册令牌：--token <注册令牌>");
  process.exit(1);
}

const registerUrl = `${apiBase}/api/v1/rpa/workers/register`;
console.log(`正在向 ${registerUrl} 换取长期令牌…`);

let body;
try {
  const response = await fetch(registerUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ registration_token: registrationToken }),
  });
  body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error?.message || body?.message || `HTTP ${response.status}`;
    throw new Error(message);
  }
} catch (error) {
  console.error("注册失败：", error instanceof Error ? error.message : error);
  process.exit(1);
}

const workerToken = body?.data?.worker_token ?? body?.worker_token;
const workerId = body?.data?.worker_id ?? body?.worker_id;
const workerName = body?.data?.name ?? body?.name;
if (!workerToken || String(workerToken).length < 20) {
  console.error("响应里没有 worker_token，请确认云端版本与接口一致");
  console.error(JSON.stringify(body, null, 2));
  process.exit(1);
}

const envPath = join(root, ".env");
const chromeProfile =
  process.env.EDGE_CHROME_PROFILE
  || (home ? join(home, "chrome-profile") : "D:\\aic-edge\\chrome-profile");
upsertEnv(envPath, {
  EDGE_API_BASE: apiBase,
  EDGE_WORKER_TOKEN: String(workerToken),
  EDGE_CDP: process.env.EDGE_CDP || "http://127.0.0.1:18800",
  EDGE_CHROME_PROFILE: chromeProfile,
});

if (!existsSync(envPath)) {
  console.error(`写入失败：找不到 ${envPath}`);
  process.exit(1);
}
const written = readFileSync(envPath, "utf8");
if (!/^EDGE_WORKER_TOKEN=.+/m.test(written) || !/^EDGE_API_BASE=.+/m.test(written)) {
  console.error(`写入不完整：${envPath}`);
  process.exit(1);
}

console.log(`已写入 ${envPath}`);
console.log(`边端：${workerName || "?"}（${workerId || "?"}）`);
console.log("");
console.log("以后在这台电脑启动边端即可。请先在 Chrome 登录经营宝/来客（测试号）。同一时间只跑一台边端。");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === "--api" || item === "-a") out.api = argv[++i];
    else if (item === "--token" || item === "-t") out.token = argv[++i];
    else if (item.startsWith("--api=")) out.api = item.slice(6);
    else if (item.startsWith("--token=")) out.token = item.slice(8);
  }
  return out;
}

function upsertEnv(path, values) {
  let text = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (text && !text.endsWith("\n")) text += "\n";
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "") continue;
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, "m");
    if (re.test(text)) text = text.replace(re, line);
    else text += `${line}\n`;
  }
  writeFileSync(path, text, "utf8");
}
