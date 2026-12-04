import assert from "node:assert/strict";
import test from "node:test";
import { activePlatforms, detectFromTargets, platformDefinition } from "./platform-registry";

test("active 只有美团和抖音；快手仅指纹占位", () => {
  assert.deepEqual(
    activePlatforms().map((item) => item.code),
    ["meituan", "douyin"],
  );
  assert.equal(platformDefinition("kuaishou")?.capability, "fingerprint_only");
  assert.equal(platformDefinition("kuaishou")?.resolveOpenUrl, undefined);
});

test("检测结果区分已知指纹与未知主机", () => {
  const result = detectFromTargets([
    { url: "https://g.dianping.com/srimworkbench/#/im", title: "经营宝" },
    { url: "https://im.kwaixiaodian.com/chat", title: "客服" },
    { url: "https://news.example.org/x", title: "新闻" },
  ]);
  assert.deepEqual(result.detected_platforms, ["meituan", "kuaishou"]);
  assert.deepEqual(result.unknown_tab_hosts, ["news.example.org"]);
});
