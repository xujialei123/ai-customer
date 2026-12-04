import assert from "node:assert/strict";
import test from "node:test";
import { vectorLiteral } from "./openai-compat";

test("向量字面量给 pgvector 用", () => {
  assert.equal(vectorLiteral([1, -0.5, 0]), "[1,-0.5,0]");
});
