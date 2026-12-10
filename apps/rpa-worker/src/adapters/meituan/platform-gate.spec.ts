import assert from "node:assert/strict";
import test from "node:test";
import { platformEdgeEnabled } from "./cloud";

test("只有 active 账号才启边端巡检；暂停/未登记都不开", () => {
  assert.equal(platformEdgeEnabled([], "meituan"), false);
  assert.equal(
    platformEdgeEnabled([{ platform_code: "meituan", automation_status: "paused" }], "meituan"),
    false,
  );
  assert.equal(
    platformEdgeEnabled([{ platform_code: "meituan", automation_status: "risk_hold" }], "meituan"),
    false,
  );
  assert.equal(
    platformEdgeEnabled([{ platform_code: "meituan", automation_status: "active" }], "meituan"),
    true,
  );
  assert.equal(
    platformEdgeEnabled(
      [
        { platform_code: "meituan", automation_status: "paused" },
        { platform_code: "douyin", automation_status: "active" },
      ],
      "meituan",
    ),
    false,
  );
  assert.equal(
    platformEdgeEnabled(
      [
        { platform_code: "meituan", automation_status: "paused" },
        { platform_code: "douyin", automation_status: "active" },
      ],
      "douyin",
    ),
    true,
  );
  // 仅有暂停号时不得启页；与 pickAccountId 不再回退到暂停号一致。
  assert.equal(
    platformEdgeEnabled([{ platform_code: "douyin", automation_status: "paused" }], "douyin"),
    false,
  );
});
