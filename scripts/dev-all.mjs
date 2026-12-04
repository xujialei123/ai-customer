/**
 * 一条命令拉起本地整套服务。
 * 数据库和 Redis 用现有的 compose 项目名 docker，避免再开一套空库。
 * 结束时只停应用进程，不关掉数据库，也不关已经登录的 Chrome。
 */
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const children = [];

const listeners = [
  [3000, "API"],
  [5173, "管理端"],
  [3920, "边端"],
  [3921, "AI"],
  [3922, "报表"],
];

loadEnvFile(join(root, ".env"));

const busy = [];
for (const [port, name] of listeners) {
  if (await portInUse(port)) busy.push(`${name} ${port}`);
}
if (busy.length > 0) {
  console.error(`这些端口已经有进程：${busy.join("、")}。先停掉再执行 pnpm dev。`);
  process.exit(1);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

try {
  await ensureDocker();
  console.log("启动数据库和 Redis");
  await exitOf(run("docker", ["compose", "-p", "docker", "-f", "infra/docker/compose.yml", "up", "-d", "--wait"]));
  console.log("编译共享包并应用迁移");
  await exitOf(run("pnpm", ["build:packages"]));
  await exitOf(run("pnpm", ["db:migrate"]));
  console.log("启动 API、管理端、AI、报表和边端");
  await exitOf(run("pnpm", [
    "--parallel",
    "--filter", "@aic/api",
    "--filter", "@aic/admin-web",
    "--filter", "@aic/ai-worker",
    "--filter", "@aic/report-worker",
    "--filter", "@aic/rpa-worker",
    "dev",
  ]));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  shutdown(1);
}

function run(command, args) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  children.push(child);
  return child;
}

function exitOf(child) {
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${commandOf(child)} 退出码 ${code ?? signal}`));
    });
  });
}

function commandOf(child) {
  const args = Array.isArray(child.spawnargs) ? child.spawnargs.slice(1) : [];
  return args.join(" ");
}

function shutdown(code) {
  for (const child of children) {
    if (child.exitCode !== null || child.killed || !child.pid) continue;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", shell: true });
    } else {
      child.kill("SIGTERM");
    }
  }
  process.exit(code);
}

/** 数据库依赖 Docker。引擎没起来时先打开 Docker Desktop，最多等两分钟。 */
async function ensureDocker() {
  if (await dockerReady()) return;
  const exe = dockerDesktopPath();
  if (!exe) throw new Error("Docker 没有在运行，也没有找到 Docker Desktop。");
  console.log("Docker 没在运行，正在打开 Docker Desktop");
  const desktop = spawn(exe, [], { detached: true, stdio: "ignore" });
  desktop.unref();
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (await dockerReady()) return;
  }
  throw new Error("Docker Desktop 已打开，但两分钟内还没有就绪。");
}

/** 找 Docker Desktop 可执行文件。找不到就不要假装引擎一会儿会自己好。 */
function dockerDesktopPath() {
  const candidates = [
    process.env.DOCKER_DESKTOP_PATH,
    "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe",
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Docker", "Docker Desktop.exe"),
  ].filter((item) => item && existsSync(item));
  return candidates[0] ?? null;
}

/** docker info 能通才算引擎就绪。单次探测最多 8 秒，避免卡死在没开的管道上。 */
function dockerReady() {
  return new Promise((resolve) => {
    const child = spawn("docker", ["info"], { stdio: "ignore", shell: process.platform === "win32" });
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

function portInUse(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(true));
    server.once("listening", () => server.close(() => resolve(false)));
    server.listen(port, "127.0.0.1");
  });
}
