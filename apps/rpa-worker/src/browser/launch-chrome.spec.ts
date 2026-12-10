import assert from "node:assert/strict";
import test from "node:test";
import { debuggingPort, isDouyinWorkbenchUrl, preferredDouyinUrl, startupUrls } from "./launch-chrome";

test("调试端口从地址里取；冷启动只开美团，抖音留给启页闸门", () => {
  assert.equal(debuggingPort("http://127.0.0.1:18800"), 18800);
  const urls = startupUrls(null);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /srimworkbench/);
  assert.equal(isDouyinWorkbenchUrl("https://life.douyin.com/cs/web"), false);
  const cached = "https://life.douyin.com/cs/web?accountId=brand-login";
  assert.deepEqual(startupUrls(cached), [urls[0]]);
  const home = "https://life.douyin.com/p/home";
  assert.equal(preferredDouyinUrl([home, cached]), cached);
  assert.equal(preferredDouyinUrl([cached, home]), cached);
});
