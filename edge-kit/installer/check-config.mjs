/**
 * 退出码 0 = 已有可用 EDGE_API_BASE + EDGE_WORKER_TOKEN；否则 1。
 * 供 start.cmd 判断要不要跑首次配置。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const home = process.env.EDGE_HOME || process.cwd();
const envPath = join(home, ".env");
if (!existsSync(envPath)) process.exit(1);

const text = readFileSync(envPath, "utf8");
const value = (key) => {
  const match = text.match(new RegExp(`^${key}=(.*)$`, "m"));
  return (match?.[1] || "").trim();
};

const api = value("EDGE_API_BASE").replace(/\/$/, "");
const token = value("EDGE_WORKER_TOKEN");
if (!api || !/^https?:\/\//i.test(api) || token.length < 20) process.exit(1);
process.exit(0);
