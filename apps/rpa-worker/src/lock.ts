import { readFileSync, unlinkSync, writeFileSync } from "node:fs";

/**
 * 同一台电脑第二个进程必须退出。
 * 锁被一个还活着的进程占用时，不能再启动一轮巡检，否则会各发一次。
 */
/** 抢到锁才继续。锁被活着的进程占着时，第二个边端必须退出，否则会各巡一次。 */
export function tryAcquireLock(path: string): "acquired" | "busy" {
  if (writePid(path)) return "acquired";
  const existing = readFileSync(path, "utf8").trim();
  if (pidAlive(existing)) return "busy";
  unlinkSync(path);
  return writePid(path) ? "acquired" : "busy";
}

/** 只删自己写下的锁。别人的锁文件不能顺手清掉。 */
export function releaseLock(path: string): void {
  try {
    if (readFileSync(path, "utf8").trim() === String(process.pid)) unlinkSync(path);
  } catch {
    // 锁文件已经不在。
  }
}

/** 独占创建锁文件。已经存在就失败，避免两个进程同时认为自己拿到了锁。 */
function writePid(path: string): boolean {
  try {
    writeFileSync(path, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

/** 进程还在就返回 true。锁文件残留但进程已经没了，下一轮可以接手。 */
function pidAlive(pidText: string): boolean {
  const pid = Number(pidText);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
