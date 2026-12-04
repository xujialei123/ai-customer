import assert from "node:assert/strict";
import test from "node:test";
import { mergeHybridHits, rankPublishedChunks, splitKnowledgeBody } from "./knowledge-search";

test("只命中正文里有的句子，短问句对不上就为空", () => {
  const chunks = [
    { id: "published", body: "上门取送需要提前联系门店，到店时间以门店安排为准。" },
    { id: "other", body: "这是内部草稿价目，不应被传进检索。" },
  ];
  const hit = rankPublishedChunks("上门取送怎么预约", chunks);
  assert.equal(hit[0]?.id, "published");
  assert.equal(rankPublishedChunks("你好", chunks).length, 0);
  assert.deepEqual(splitKnowledgeBody("第一段。\n\n第二段。"), ["第一段。", "第二段。"]);
});

test("混合检索会合并字面与向量分", () => {
  const merged = mergeHybridHits({
    lexical: [{ id: "a", body: "字面", score: 0.8 }],
    vector: [
      { id: "a", body: "字面", score: 0.6 },
      { id: "b", body: "向量", score: 0.95 },
    ],
  });
  assert.equal(merged.find((row) => row.id === "a")?.id, "a");
  assert.ok((merged.find((row) => row.id === "b")?.score ?? 0) >= 0.5);
  assert.ok((merged.find((row) => row.id === "a")?.score ?? 0) > (merged.find((row) => row.id === "b")?.score ?? 0));
});
