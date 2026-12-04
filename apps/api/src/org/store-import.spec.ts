import assert from "node:assert/strict";
import test from "node:test";
import { parseStoreCsv } from "./store-import";

test("中文表头能拆出有效行，缺地址和重复编号单独列出", () => {
  const parsed = parseStoreCsv([
    "编号,名称,地址,状态",
    "NS100,南山店,\"深圳市南山区示例路 1 号, A 座\",active",
    "NS101,缺地址店,,active",
    "NS100,重复店,深圳市南山区示例路 2 号,active",
    "NS102,状态不对,深圳市南山区示例路 3 号,gone",
  ].join("\n"));
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].input.store_code, "NS100");
  assert.equal(parsed.rows[0].input.address, "深圳市南山区示例路 1 号, A 座");
  assert.deepEqual(parsed.errors.map((error) => [error.row, error.message]), [
    [3, "编号、名称、地址都要填"],
    [4, "表格里编号重复"],
    [5, "状态只能是 active、paused 或 closed"],
  ]);
});

test("不认识的表头整表退回，不把数据行悄悄丢掉", () => {
  const parsed = parseStoreCsv("编号,名称,地址,备注\nNS100,南山店,示例路,\n");
  assert.equal(parsed.rows.length, 0);
  assert.equal(parsed.errors[0]?.message, "表头有不认识的列：备注");
});
