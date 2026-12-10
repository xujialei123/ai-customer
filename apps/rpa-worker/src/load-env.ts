/**
 * 边端单独启动时，工作目录在 apps/rpa-worker，令牌写在仓库根目录的 .env。
 * 不引用 API 源码，避免类型检查把根目录扩到这个包外面。
 * 普通变量：进程里已有的不覆盖（方便容器注入）。
 * EDGE_*：以仓库 .env 为准并覆盖，避免 Cursor/终端里残留的旧 API 地址把边端连到另一套环境。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** 边端身份相关，必须跟当前目录 .env 走，不能被壳层旧环境带跑。 */
const EDGE_OVERRIDE_KEYS = new Set([
  "EDGE_API_BASE",
  "EDGE_WORKER_TOKEN",
  "EDGE_ACCOUNT_IDS",
  "EDGE_CDP",
  "EDGE_CHROME_PROFILE",
  "EDGE_CHROME_PATH",
]);

export function loadDotEnv(): void {
  let dir = process.cwd();
  for (let i = 0; i < 5; i += 1) {
    const path = join(dir, ".env");
    if (existsSync(path)) {
      applyEnvFile(readFileSync(path, "utf8"));
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

function applyEnvFile(text: string): void {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (EDGE_OVERRIDE_KEYS.has(key) || process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
