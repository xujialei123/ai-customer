import assert from "node:assert/strict";
import test from "node:test";
import { maskPhone } from "./phone";

test("11 位手机号保留前三后四", () => {
  assert.equal(maskPhone("13812341234"), "138****1234");
  assert.equal(maskPhone("138 1234 1234"), "138****1234");
});

test("过短的号码不露出任何数字", () => {
  assert.equal(maskPhone("12345"), "****");
});
