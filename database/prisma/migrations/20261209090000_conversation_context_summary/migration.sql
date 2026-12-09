-- AI 本会话滚动摘要（不复用列表预览 summary_text）
ALTER TABLE "conversations" ADD COLUMN "context_summary" TEXT;
ALTER TABLE "conversations" ADD COLUMN "context_summary_thru_seq" BIGINT;
ALTER TABLE "conversations" ADD COLUMN "context_summary_at" TIMESTAMPTZ(6);
