/**
 * Postgres 全量备份。
 *
 * - DATABASE_URL 里 Prisma 专用的查询参数（?schema=public、connection_limit 等）会被忽略，
 *   只把 host / port / user / database / password 交给 pg_dump。
 * - 没配 DATABASE_URL 时，会尝试读取仓库根目录的 .env（只补缺失的变量，不覆盖已有环境变量）。
 * - 数据库跑在容器里、主机没装 pg_dump 时，设置 DB_CONTAINER=<容器名> 改为在容器内执行 pg_dump。
 * - BACKUP_DIR 指定输出目录（默认 <repo>/backups）。
 * - BACKUP_KEEP_DAYS > 0 时，备份完成后删除超过该天数的旧备份（只删本脚本生成的文件名）。
 *
 * 生产仍应配合加密上传与恢复演练；本脚本只负责在本地落一份可恢复的全量备份。
 */
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** 只补齐缺失项，避免覆盖调用方显式传入的环境变量。 */
function loadRepoEnv() {
  let text = "";
  try {
    text = readFileSync(join(root, ".env"), "utf8");
  } catch {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadRepoEnv();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL，无法备份（可在仓库根目录 .env 中配置）");
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(url);
} catch {
  console.error("DATABASE_URL 不是合法的连接串");
  process.exit(1);
}

const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
if (!dbName) {
  console.error("DATABASE_URL 缺少数据库名");
  process.exit(1);
}
const host = parsed.hostname || "127.0.0.1";
const port = parsed.port || "5432";
const user = decodeURIComponent(parsed.username) || "postgres";
const password = decodeURIComponent(parsed.password);
const sslmode = parsed.searchParams.get("sslmode");

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = process.env.BACKUP_DIR || join(root, "backups");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `postgres-${stamp}.sql`);

const container = (process.env.DB_CONTAINER || "").trim();
const dumpArgs = ["--no-owner", "--no-acl"];
const env = { ...process.env };
if (password) env.PGPASSWORD = password;
if (sslmode) env.PGSSLMODE = sslmode;

let result;
if (container) {
  // 容器内执行：主机没有 pg_dump 也能备份。stdout 直接写文件，避免整库进内存。
  const fd = openSync(outFile, "w");
  try {
    result = spawnSync(
      "docker",
      ["exec", "-i", container, "pg_dump", "-U", user, "-d", dbName, ...dumpArgs],
      { stdio: ["ignore", fd, "inherit"] },
    );
  } finally {
    closeSync(fd);
  }
} else {
  result = spawnSync(
    "pg_dump",
    ["-h", host, "-p", port, "-U", user, "-d", dbName, ...dumpArgs, "-f", outFile],
    { stdio: "inherit", env, shell: process.platform === "win32" },
  );
}

if (result.error || result.status !== 0) {
  console.error("pg_dump 失败。请确认已安装 PostgreSQL 客户端，或设置 DB_CONTAINER 走容器内备份。");
  console.error(result.error?.message ?? `退出码 ${result.status}`);
  process.exit(result.status || 1);
}

const sizeKb = Math.round(statSync(outFile).size / 1024);
console.log(`备份完成：${outFile}（${sizeKb} KB）`);

const keepDays = Number(process.env.BACKUP_KEEP_DAYS || 0);
if (Number.isFinite(keepDays) && keepDays > 0) {
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of readdirSync(outDir)) {
    if (!/^postgres-\d{4}-\d{2}-\d{2}T[\d-]+Z\.sql$/.test(name)) continue;
    const file = join(outDir, name);
    if (statSync(file).mtimeMs >= cutoff) continue;
    unlinkSync(file);
    removed += 1;
  }
  if (removed > 0) console.log(`已清理 ${removed} 个超过 ${keepDays} 天的旧备份`);
}
