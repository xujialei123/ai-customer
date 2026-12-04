/**
 * 本地/演练用的 Postgres 全量备份骨架。
 * 需要本机有 pg_dump，且 DATABASE_URL 已配置。
 * 生产应走加密上传与季度恢复演练，本脚本只负责落一份 .sql。
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL，无法备份");
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = process.env.BACKUP_DIR || join(root, "backups");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `postgres-${stamp}.sql`);

const result = spawnSync("pg_dump", [url, "--no-owner", "--no-acl", "-f", outFile], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (result.status !== 0) {
  console.error("pg_dump 失败。请确认本机已安装 PostgreSQL 客户端工具。");
  process.exit(result.status ?? 1);
}
console.log(`已写出 ${outFile}`);
