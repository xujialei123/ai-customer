CREATE TABLE "knowledge_query_logs" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "conversation_id" UUID,
    "query_text" TEXT NOT NULL,
    "hit" BOOLEAN NOT NULL,
    "top_score" DECIMAL(8,4),
    "chunk_ids" UUID[] NOT NULL DEFAULT '{}',
    "score_detail" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "knowledge_query_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "knowledge_query_logs_brand_id_created_at_idx" ON "knowledge_query_logs"("brand_id", "created_at");
CREATE INDEX "knowledge_query_logs_brand_id_hit_created_at_idx" ON "knowledge_query_logs"("brand_id", "hit", "created_at");
ALTER TABLE "knowledge_query_logs" ADD CONSTRAINT "knowledge_query_logs_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
