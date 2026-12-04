ALTER TABLE "ai_runs" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'suggestion';
ALTER TABLE "ai_runs" ADD COLUMN "prompt_version_id" UUID;
ALTER TABLE "ai_runs" ADD COLUMN "model_name" TEXT;
ALTER TABLE "ai_runs" ADD COLUMN "prompt_tokens" INTEGER;
ALTER TABLE "ai_runs" ADD COLUMN "completion_tokens" INTEGER;
ALTER TABLE "ai_runs" ADD COLUMN "guard_result" JSONB;
ALTER TABLE "ai_runs" ADD COLUMN "cited_chunk_ids" UUID[] NOT NULL DEFAULT '{}';

CREATE INDEX "ai_runs_status_created_at_idx" ON "ai_runs"("status", "created_at");

CREATE TABLE "daily_report_comments" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "stat_date" TIMESTAMPTZ(6) NOT NULL,
    "body" TEXT NOT NULL,
    "prompt_version_id" UUID,
    "model_name" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "daily_report_comments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_report_comments_brand_id_stat_date_key" ON "daily_report_comments"("brand_id", "stat_date");
ALTER TABLE "daily_report_comments" ADD CONSTRAINT "daily_report_comments_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
