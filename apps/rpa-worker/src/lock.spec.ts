import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { releaseLock, tryAcquireLock } from "./lock";

test("已经有边端时，第二个进程拿不到锁", () => {
  const dir = mkdtempSync(join(tmpdir(), "aic-edge-"));
  const path = join(dir, "edge.lock");
  assert.equal(tryAcquireLock(path), "acquired");
  assert.equal(tryAcquireLock(path), "busy");
  releaseLock(path);
  assert.equal(tryAcquireLock(path), "acquired");
  releaseLock(path);
});
