import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const artifacts = join(root, "artifacts");
const templates = join(root, "edge-kit", "installer");
const worker = join(root, "apps", "rpa-worker");
const requireFromRoot = createRequire(import.meta.url);
const compiler = join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");

if (process.platform !== "win32" || process.arch !== "x64" || Number(process.versions.node.split(".")[0]) < 22) {
  throw new Error("请在 Windows x64 上使用 Node.js 22+ 构建。");
}
if (!existsSync(compiler)) throw new Error("缺少 Windows .NET Framework C# 编译器。");

execFileSync("pnpm", ["build:packages"], { cwd: root, shell: true, stdio: "inherit" });
mkdirSync(artifacts, { recursive: true });
const staging = mkdtempSync(join(artifacts, "edge-installer-"));
const payload = join(staging, "payload");
mkdirSync(payload);
cpSync(process.execPath, join(payload, "node.exe"));
const localLicense = process.env.EDGE_INSTALLER_NODE_LICENSE;
if (localLicense) {
  cpSync(resolve(localLicense), join(payload, "NODE-LICENSE.txt"));
} else {
  execFileSync("curl.exe", ["--fail", "--silent", "--show-error", "--max-time", "25", "--output",
    join(payload, "NODE-LICENSE.txt"), `https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`],
  { stdio: "inherit" });
}
for (const name of ["start.cmd", "setup.mjs", "check-config.mjs", "reconfigure.cmd", "说明.txt"]) {
  const from = join(templates, name);
  const to = join(payload, name);
  if (name.endsWith(".cmd")) {
    // CMD 按系统 ANSI 读脚本；UTF-8 中文会吞掉相邻 ASCII（echo→cho、check→heck）。
    const body = readFileSync(from, "utf8");
    if (/[^\x09\x0a\x0d\x20-\x7e]/.test(body)) {
      throw new Error(`${name} 必须是纯 ASCII，否则中文 Windows 下会拆坏命令。`);
    }
    writeFileSync(to, body, "utf8");
  } else if (name.endsWith(".txt")) {
    writeFileSync(to, `\uFEFF${readFileSync(from, "utf8").replace(/^\uFEFF/, "")}`, "utf8");
  } else {
    cpSync(from, to);
  }
}
cpSync(join(root, "scripts", "edge-enroll.mjs"), join(payload, "edge-enroll.mjs"));

const tsxRequire = createRequire(requireFromRoot.resolve("tsx/package.json"));
const { build } = tsxRequire("esbuild");
await build({
  entryPoints: [join(worker, "src", "main.ts")],
  outfile: join(payload, "worker.cjs"),
  bundle: true,
  packages: "external",
  platform: "node",
  target: "node22",
});
copyDependencies(worker, payload, new Map());

const trayIcon = join(templates, "aic-edge.ico");
if (!existsSync(trayIcon)) throw new Error("缺少 edge-kit/installer/aic-edge.ico");
cpSync(trayIcon, join(payload, "aic-edge.ico"));
const trayExe = join(payload, "AIC-Edge.exe");
execFileSync(compiler, [
  "/nologo",
  "/target:winexe",
  "/platform:x64",
  "/codepage:65001",
  "/reference:System.Windows.Forms.dll,System.Drawing.dll",
  `/win32icon:${trayIcon}`,
  `/out:${trayExe}`,
  join(templates, "EdgeTray.cs"),
], { stdio: "inherit" });
if (!existsSync(trayExe)) throw new Error("未能编译 AIC-Edge.exe 托盘宿主。");

const archive = join(staging, "payload.zip");
execFileSync("tar.exe", ["-a", "-c", "-f", archive, "-C", payload, "."], { stdio: "inherit" });
const installer = join(staging, "AIC-Edge-Setup-x64.exe");
execFileSync(compiler, ["/nologo", "/target:winexe", "/platform:x64", "/codepage:65001",
  "/reference:System.IO.Compression.dll,System.IO.Compression.FileSystem.dll,System.Windows.Forms.dll",
  `/win32icon:${trayIcon}`,
  `/resource:${archive},payload.zip`, `/out:${installer}`, join(templates, "Setup.cs")], { stdio: "inherit" });
const output = join(artifacts, "AIC-Edge-Setup-x64.exe");
cpSync(installer, output);
console.log(`已生成 ${output}`);
console.log("请提交 artifacts/AIC-Edge-Setup-x64.exe，便于 Linux 部署机给管理端「Windows 安装包」下载。");

function copyDependencies(source, target, ancestors) {
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  const from = createRequire(join(source, "package.json"));
  const packages = new Map(ancestors);
  const children = [];
  for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
    const dependency = from.resolve.paths(name)?.map((path) => join(path, name))
      .find((path) => existsSync(join(path, "package.json")));
    if (!dependency) throw new Error(`缺少运行依赖 ${manifest.name} → ${name}`);
    const real = realpathSync(dependency);
    if (packages.get(name) === real) continue;
    packages.set(name, real);
    const destination = join(target, "node_modules", name);
    mkdirSync(destination, { recursive: true });
    if (version.startsWith("workspace:")) {
      cpSync(join(real, "package.json"), join(destination, "package.json"));
      cpSync(join(real, "dist"), join(destination, "dist"), { recursive: true });
    } else {
      cpSync(real, destination, { recursive: true, filter: (path) => !path.slice(real.length).split(/[\\/]/).includes("node_modules") });
    }
    children.push([real, destination]);
  }
  for (const [source, target] of children) copyDependencies(source, target, packages);
}
