import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

async function main() {
  const home = (process.env.EDGE_HOME || "").trim();
  if (!home) {
    console.error("请从开始菜单打开 AIC Edge / AIC Edge Reconfigure。");
    process.exitCode = 1;
    return;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const api = new URL((await rl.question("管理后台地址: ")).trim());
    if (!["http:", "https:"].includes(api.protocol) || api.username || api.password ||
      api.search || api.hash || api.pathname !== "/") {
      throw new Error("请输入管理后台根地址，例如 http://kfagent.example.com/");
    }
    const token = (await rl.question("管理端签发的一次性注册令牌: ")).trim();
    if (token.length < 20) throw new Error("请检查注册令牌。");

    // 直接跑安装目录里的 edge-enroll.mjs。
    // 不要 cpSync 覆盖 %LOCALAPPDATA%\AICEdge\scripts\：Node 在部分中文路径 Windows 上
    // 覆盖已存在文件会抛 errno 0「The operation completed successfully」假错误。
    const enrollment = join(here, "edge-enroll.mjs");
    if (!existsSync(enrollment)) throw new Error(`缺少 ${enrollment}`);
    mkdirSync(join(home, "scripts"), { recursive: true });

    console.log("正在向云端换取长期令牌…");
    const result = spawnSync(process.execPath, [enrollment], {
      cwd: home,
      encoding: "utf8",
      env: {
        ...process.env,
        EDGE_HOME: home,
        EDGE_API_BASE: api.origin,
        EDGE_REGISTRATION_TOKEN: token,
        EDGE_CHROME_PROFILE: process.env.EDGE_CHROME_PROFILE || join(home, "chrome-profile"),
      },
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`配对失败（exit ${result.status ?? "null"}）。注册令牌可能已失效，请到管理端重新签发。`);
    }

    const envPath = join(home, ".env");
    if (!existsSync(envPath)) {
      throw new Error(`配对后未找到 ${envPath}，请重试或检查磁盘权限。`);
    }
    console.log(`配置完成：${envPath}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

await main();
