import assert from "node:assert/strict";
import test from "node:test";
import { parseProductCsv } from "./product-import";

test("商品映射表格分出草稿和失败行", () => {
  const parsed = parseProductCsv([
    "平台账号,平台商品号,商品名称,门店编号",
    "工作台验收,SKU-1,\"洗护套餐, 标准\",NS001",
    "工作台验收,,缺名称,NS001",
    "工作台验收,SKU-1,重复套餐,NS001",
  ].join("\n"));
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].name, "洗护套餐, 标准");
  assert.equal(parsed.rows[0].storeCode, "NS001");
  assert.deepEqual(parsed.errors.map((error) => error.message), [
    "平台账号、平台商品号、商品名称都要填",
    "表格里同一账号的商品号重复",
  ]);
});
