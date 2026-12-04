-- 选定千问 text-embedding-v3 默认 1024 维后再建列。与架构约定一致。
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "knowledge_chunks" ADD COLUMN "embedding" vector(1024);
ALTER TABLE "knowledge_chunks" ADD COLUMN "embedding_model" TEXT;

CREATE INDEX "knowledge_chunks_embedding_hnsw_idx"
  ON "knowledge_chunks"
  USING hnsw ("embedding" vector_cosine_ops);
