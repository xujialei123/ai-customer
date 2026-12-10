/**
 * 打 Windows 边端便携包（不含 .env / 密钥 / Node / Chrome）。
 *
 *   pnpm edge:pack
 *
 * 产物：artifacts/edge-runtime-win/ 与 artifacts/edge-runtime-win.zip
 * 管理端 GET /api/v1/rpa/edge-kit 下载该 zip。
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, "artifacts", "edge-runtime-win");
const outZip = join(root, "artifacts", "edge-runtime-win.zip");
const portableKit = join(root, "edge-kit", "portable");

console.log("构建共享包…");
execFileSync("pnpm", ["build:packages"], { cwd: root, stdio: "inherit", shell: true });

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// bat 用 ASCII 正文，避免 CMD 把 UTF-8 中文解析坏导致闪退；说明用 UTF-8 BOM 方便记事本。
const portableFiles = [
  "首次配置.bat",
  "启动边端.bat",
  "停止边端.bat",
  "重启边端.bat",
  "1-setup.bat",
  "2-start.bat",
  "3-stop.bat",
  "4-restart.bat",
  "说明.txt",
];
for (const name of portableFiles) {
  const from = join(portableKit, name);
  if (!existsSync(from)) throw new Error(`缺少便携模板：${from}`);
  const to = join(outDir, name);
  if (name.endsWith(".txt")) {
    writeFileSync(to, `\uFEFF${readFileSync(from, "utf8").replace(/^\uFEFF/, "")}`, "utf8");
  } else {
    cpSync(from, to);
  }
}

writeFileSync(
  join(outDir, "package.json"),
  `${JSON.stringify(
    {
      name: "aic-edge",
      private: true,
      packageManager: "pnpm@10.29.3",
      engines: { node: ">=22" },
      scripts: {
        edge: "pnpm --filter @aic/rpa-worker start",
        "edge:enroll": "node scripts/edge-enroll.mjs",
        "edge:setup": "node scripts/edge-first-setup.mjs",
      },
      devDependencies: {
        tsx: "^4.19.3",
      },
    },
    null,
    2,
  )}\n`,
  "utf8",
);

writeFileSync(
  join(outDir, "pnpm-workspace.yaml"),
  ["packages:", "  - 'apps/*'", "  - 'packages/*'", ""].join("\n"),
  "utf8",
);

mkdirSync(join(outDir, "scripts"), { recursive: true });
cpSync(join(root, "scripts", "edge-enroll.mjs"), join(outDir, "scripts", "edge-enroll.mjs"));
cpSync(join(root, "scripts", "edge-first-setup.mjs"), join(outDir, "scripts", "edge-first-setup.mjs"));

copyPackage("contracts");
copyPackage("logger");
copyRpaWorker();

writeFileSync(
  join(outDir, ".gitignore"),
  [".env", ".env.*", "node_modules/", "*.log", ""].join("\n"),
  "utf8",
);

if (existsSync(outZip)) rmSync(outZip);
mkdirSync(dirname(outZip), { recursive: true });
zipFolder(outDir, outZip);

const zipStat = statSync(outZip);
console.log("");
console.log(`已生成目录：${outDir}`);
console.log(`已生成压缩包：${outZip}（${Math.round(zipStat.size / 1024)} KB）`);
console.log("请确认包内没有 .env。请提交 artifacts/edge-runtime-win.zip，便于 Linux 部署机直接给管理端下载。");

function copyPackage(name) {
  const src = join(root, "packages", name);
  const dest = join(outDir, "packages", name);
  mkdirSync(dest, { recursive: true });
  cpSync(join(src, "package.json"), join(dest, "package.json"));
  const dist = join(src, "dist");
  if (!existsSync(dist)) throw new Error(`缺少 packages/${name}/dist，请先 pnpm build:packages`);
  cpSync(dist, join(dest, "dist"), { recursive: true });
}

function copyRpaWorker() {
  const src = join(root, "apps", "rpa-worker");
  const dest = join(outDir, "apps", "rpa-worker");
  mkdirSync(join(dest, "src"), { recursive: true });
  const pkg = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
  pkg.scripts = {
    start: "tsx src/main.ts",
  };
  // 运行依赖保留；tsx 由便携根 devDependencies 提供。
  pkg.devDependencies = { tsx: "^4.19.3" };
  writeFileSync(join(dest, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  copyTsTree(join(src, "src"), join(dest, "src"));
}

function copyTsTree(fromDir, toDir) {
  mkdirSync(toDir, { recursive: true });
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    const from = join(fromDir, entry.name);
    const to = join(toDir, entry.name);
    if (entry.isDirectory()) {
      copyTsTree(from, to);
      continue;
    }
    if (!entry.isFile()) continue;
    if (entry.name.endsWith(".spec.ts")) continue;
    if (entry.name.startsWith("tmp-")) continue;
    if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".md")) continue;
    cpSync(from, to);
  }
}

function zipFolder(folder, zipPath) {
  if (process.platform === "win32") {
    const ps = [
      "$ErrorActionPreference='Stop'",
      `Compress-Archive -Path (Join-Path '${folder.replace(/'/g, "''")}' '*') -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
    ].join("; ");
    execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
    return;
  }
  execFileSync("zip", ["-r", zipPath, "."], { cwd: folder, stdio: "inherit" });
}
