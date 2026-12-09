/**
 * 便携包「首次配置」交互入口（UTF-8，避免 bat 中文乱码/闪退）。
 *
 *   node scripts/edge-first-setup.mjs
 *
 * 会询问云端地址与管理端签发的注册令牌，必要时 pnpm install，再调用 edge-enroll。
 */
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

try {
  if (!input.isTTY || !output.isTTY) {
    console.error("需要在可交互的命令行窗口运行（双击 1-setup.bat，或在该目录打开 cmd 再运行）。");
    process.exitCode = 1;
  } else {
    const rl = createInterface({ input, output });
    try {
      console.log("");
      console.log("=== 边端首次配置 ===");
      console.log("请先打开：管理端 → 边端 → 签发令牌（令牌只显示一次）");
      console.log("然后把「云端地址」和「注册令牌」粘贴到下面。");
      console.log("");

      const api = (await rl.question("云端地址（例如 http://124.70.65.237:8088）: ")).trim().replace(/\/$/, "");
      const token = (await rl.question("注册令牌: ")).trim();

      if (!api) {
        console.error("云端地址不能为空。");
        process.exitCode = 1;
      } else if (!token || token.length < 20) {
        console.error("注册令牌无效（太短或为空）。请到管理端重新签发。");
        process.exitCode = 1;
      } else {
        ensurePnpm();
        ensureInstall();
        const enroll = spawnSync(
          process.platform === "win32" ? "pnpm.cmd" : "pnpm",
          ["edge:enroll", "--", "--api", api, "--token", token],
          { cwd: root, stdio: "inherit", shell: true, env: process.env },
        );
        if (enroll.status !== 0) {
          console.error("配置失败。请检查云端地址是否可访问、令牌是否未过期。");
          process.exitCode = 1;
        } else {
          console.log("");
          console.log("配置成功。日常请双击「启动边端.bat」或 2-start.bat。");
          console.log("启动前请在本机 Chrome 登录经营宝 / 来客（测试号）。");
        }
      }
    } finally {
      rl.close();
    }
  }
} catch (error) {
  console.error("首次配置异常：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

function ensurePnpm() {
  const check = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["-v"], {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });
  if (check.status === 0) return;
  console.log("未找到 pnpm，尝试 corepack enable …");
  const enable = spawnSync("corepack", ["enable"], { cwd: root, stdio: "inherit", shell: true });
  if (enable.status !== 0) {
    throw new Error("corepack enable 失败。请安装 Node.js 22+ 后手动执行: corepack enable");
  }
  spawnSync("corepack", ["prepare", "pnpm@10.29.3", "--activate"], {
    cwd: root,
    stdio: "inherit",
    shell: true,
  });
  const again = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["-v"], {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });
  if (again.status !== 0) {
    throw new Error("仍未找到 pnpm。请安装 Node.js 22+ 后执行: corepack enable");
  }
}

function ensureInstall() {
  if (existsSync(join(root, "node_modules"))) return;
  console.log("");
  console.log("首次安装依赖，可能需要几分钟 …");
  const install = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["install"], {
    cwd: root,
    stdio: "inherit",
    shell: true,
  });
  if (install.status !== 0) {
    throw new Error("pnpm install 失败");
  }
}
