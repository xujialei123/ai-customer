/**
 * 边端单独启动时，工作目录在 apps/rpa-worker，令牌写在仓库根目录的 .env。
 * 不引用 API 源码，避免类型检查把根目录扩到这个包外面。
 * 已经存在的环境变量不覆盖。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
