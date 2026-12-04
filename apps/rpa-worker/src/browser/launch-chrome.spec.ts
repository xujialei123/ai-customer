import assert from "node:assert/strict";
import test from "node:test";
import { debuggingPort, isDouyinWorkbenchUrl, preferredDouyinUrl, startupUrls } from "./launch-chrome";

test("调试端口从地址里取，抖音没有缓存时先开商家首页", () => {
  assert.equal(debuggingPort("http://127.0.0.1:18800"), 18800);
  const [meituan, douyin] = startupUrls(null);
  assert.match(meituan, /srimworkbench/);
  assert.equal(douyin, "https://life.douyin.com/p/home");
  assert.equal(isDouyinWorkbenchUrl("https://life.douyin.com/cs/web"), false);
  const cached = "https://life.douyin.com/cs/web?accountId=brand-login";
  assert.equal(startupUrls(cached)[1], cached);
  const home = "https://life.douyin.com/p/home";
  assert.equal(preferredDouyinUrl([home, cached]), cached);
  assert.equal(preferredDouyinUrl([cached, home]), cached);
});
