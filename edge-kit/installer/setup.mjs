import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

const home = process.env.EDGE_HOME;
if (!home) throw new Error("请从开始菜单打开 AIC Edge。");
const rl = createInterface({ input: stdin, output: stdout });
try {
  const api = new URL((await rl.question("管理后台地址: ")).trim());
  if (!["http:", "https:"].includes(api.protocol) || api.username || api.password ||
    api.search || api.hash || api.pathname !== "/") {
    throw new Error("请输入管理后台根地址，例如 https://客服域名。");
  }
  const token = (await rl.question("管理端签发的一次性注册令牌: ")).trim();
  if (token.length < 20) throw new Error("请检查注册令牌。");
  const scripts = join(home, "scripts");
  mkdirSync(scripts, { recursive: true });
  const enrollment = join(scripts, "edge-enroll.mjs");
  cpSync(new URL("./edge-enroll.mjs", import.meta.url), enrollment);
  const result = spawnSync(process.execPath, [enrollment], {
    cwd: home,
    stdio: "inherit",
    env: { ...process.env, EDGE_API_BASE: api.origin, EDGE_REGISTRATION_TOKEN: token,
      EDGE_CHROME_PROFILE: process.env.EDGE_CHROME_PROFILE || join(home, "chrome-profile") },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rl.close();
}
