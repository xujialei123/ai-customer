/**
 * 一键安装本地/单机环境：依赖、.env、Docker 库、迁移、可选种子、编译共享包。
 * 不启动长期服务；装完后执行 pnpm dev 或按部署文档启生产进程。
 *
 *   pnpm install:local
 *   node scripts/install.mjs
 *   node scripts/install.mjs --seed
 *   node scripts/install.mjs --skip-docker
 */
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = new Set(process.argv.slice(2));
const wantSeed = args.has("--seed");
const skipDocker = args.has("--skip-docker");
const win = process.platform === "win32";

function run(command, cmdArgs, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, cmdArgs, {
      cwd: root,
      stdio: "inherit",
      shell: win,
      env: process.env,
      ...opts,
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${cmdArgs.join(" ")} 失败（${code ?? signal}）`));
    });
  });
}

function step(title) {
  console.log(`\n==> ${title}`);
}

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function ensureNode() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isFinite(major) || major < 22) {
    throw new Error(`需要 Node.js ≥ 22，当前 ${process.version}`);
  }
  console.log(`Node ${process.version}`);
}

async function ensurePnpm() {
  try {
    await run("pnpm", ["-v"]);
  } catch {
    throw new Error("未找到 pnpm。请先启用 corepack：corepack enable && corepack prepare pnpm@10.29.3 --activate");
  }
}

function ensureEnv() {
  const envPath = join(root, ".env");
  const example = join(root, ".env.example");
  if (!existsSync(envPath)) {
    if (!existsSync(example)) throw new Error("缺少 .env.example，无法生成 .env");
    copyFileSync(example, envPath);
    console.log("已从 .env.example 生成 .env，请按需改密钥后再用于生产");
  } else {
    console.log(".env 已存在，保留不覆盖");
  }
  loadEnvFile(envPath);
}

function ensureLogsDir() {
  const dir = join(root, "logs");
  mkdirSync(dir, { recursive: true });
  const keep = join(dir, ".gitkeep");
  if (!existsSync(keep)) writeFileSync(keep, "");
  console.log("日志目录 logs/ 已就绪（pino 默认写入 logs/{service}.log，LOG_DIR=off 可关）");
}

async function ensureDocker() {
  if (skipDocker) {
    console.log("已跳过 Docker（--skip-docker）。请自行准备 DATABASE_URL / REDIS_URL");
    return;
  }
  const ready = await dockerReady();
  if (!ready) {
    const exe = dockerDesktopPath();
    if (!exe) throw new Error("Docker 未就绪且找不到 Docker Desktop");
    console.log("正在打开 Docker Desktop…");
    spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await sleep(2000);
      if (await dockerReady()) break;
    }
    if (!(await dockerReady())) throw new Error("Docker Desktop 两分钟内未就绪");
  }
  step("启动 Postgres + Redis");
  await run("docker", ["compose", "-p", "docker", "-f", "infra/docker/compose.yml", "up", "-d", "--wait"]);
}

function dockerDesktopPath() {
  const candidates = [
    process.env.DOCKER_DESKTOP_PATH,
    "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe",
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Docker", "Docker Desktop.exe"),
  ].filter((item) => item && existsSync(item));
  return candidates[0] ?? null;
}

function dockerReady() {
  return new Promise((resolve) => {
    const child = spawn("docker", ["info"], { stdio: "ignore", shell: win });
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, 8000);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log("AIC 一键安装（本地/单机）");
  step("检查运行时");
  ensureNode();
  await ensurePnpm();

  step("环境文件与日志目录");
  ensureEnv();
  ensureLogsDir();

  step("安装依赖");
  await run("pnpm", ["install"]);

  await ensureDocker();

  step("编译共享包");
  await run("pnpm", ["build:packages"]);

  step("Prisma Client + 迁移");
  await run("pnpm", ["db:generate"]);
  await run("pnpm", ["db:migrate"]);

  if (wantSeed) {
    step("写入种子管理员（--seed）");
    if (!process.env.SEED_ADMIN_EMAIL || !process.env.SEED_ADMIN_PASSWORD) {
      console.warn("未设置 SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD，跳过 seed");
    } else {
      await run("pnpm", ["db:seed"]);
    }
  } else {
    console.log("未执行 seed。需要管理员时加：node scripts/install.mjs --seed");
  }

  console.log(`
安装完成。

下一步：
  开发整套进程：  pnpm dev
  只起 API：      pnpm --filter @aic/api dev
  生产流程：      见 docs/deploy/完整部署流程.md

日志：
  框架为 pino（@aic/logger）。默认同时打控制台并写入 logs/{service}.log。
  可调：LOG_LEVEL、LOG_DIR、LOG_PRETTY（见 .env.example）。
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
