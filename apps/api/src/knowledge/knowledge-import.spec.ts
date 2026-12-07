import assert from "node:assert/strict";
import test from "node:test";
import { parseKnowledgeCsv } from "./knowledge-import";

test("知识表格留下草稿；类别可省略；缺正文和陌生类别单独失败", () => {
  const parsed = parseKnowledgeCsv([
    "标题,类别,正文",
    "洗护时效,时效,\"正常 5-7 天, 特殊污渍另说\"",
    "缺正文,价格,",
    "随便写,未知类,一段话",
  ].join("\n"));
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].category, "时效");
  assert.equal(parsed.rows[0].body, "正常 5-7 天, 特殊污渍另说");
  assert.deepEqual(parsed.errors.map((error) => error.message), ["标题和正文都要填", "类别不在名单里"]);
});

test("只有标题和正文时类别默认未分类", () => {
  const parsed = parseKnowledgeCsv([
    "标题,正文",
    "取件说明,请提前预约上门取件",
  ].join("\n"));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].category, "未分类");
  assert.equal(parsed.rows[0].title, "取件说明");
});
