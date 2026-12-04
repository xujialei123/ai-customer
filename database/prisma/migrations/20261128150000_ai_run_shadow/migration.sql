-- 影子对照记在同一条建议上。不新增发送任务。

ALTER TABLE "ai_runs" ADD COLUMN "would_auto_send" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ai_runs" ADD COLUMN "adopted" BOOLEAN;
ALTER TABLE "ai_runs" ADD COLUMN "price_flagged" BOOLEAN NOT NULL DEFAULT false;
