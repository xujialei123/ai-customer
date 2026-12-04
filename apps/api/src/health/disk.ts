import { promises as fs } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DiskSpace {
  path: string;
  freeBytes: number | null;
  totalBytes: number | null;
  usedRatio: number | null;
}

/** 优先用 Node 的 statfs；Windows 读不到时再问本机卷信息。 */
export async function checkDiskSpace(targetPath: string): Promise<DiskSpace> {
  try {
    const stats = await fs.statfs(targetPath);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const free = Number(stats.bavail) * Number(stats.bsize);
    if (total > 0) {
      return { path: targetPath, freeBytes: free, totalBytes: total, usedRatio: 1 - free / total };
    }
  } catch {
    // 继续走 Windows 回退
  }
  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync("powershell", [
        "-NoProfile",
        "-Command",
        `(Get-PSDrive -Name ((Resolve-Path '${targetPath.replace(/'/g, "''")}').Path.Substring(0,1))).Free, (Get-PSDrive -Name ((Resolve-Path '${targetPath.replace(/'/g, "''")}').Path.Substring(0,1))).Used`,
      ], { timeout: 5000, windowsHide: true });
      const parts = stdout.trim().split(/\s+/).map(Number);
      const free = parts[0];
      const used = parts[1];
      if (Number.isFinite(free) && Number.isFinite(used) && free + used > 0) {
        const total = free + used;
        return { path: targetPath, freeBytes: free, totalBytes: total, usedRatio: used / total };
      }
    } catch {
      // ignore
    }
  }
  return { path: targetPath, freeBytes: null, totalBytes: null, usedRatio: null };
}
