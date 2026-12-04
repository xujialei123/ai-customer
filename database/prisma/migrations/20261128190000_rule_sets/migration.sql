-- 规则按版本保存。同一品牌同一名称只有一份 published。
CREATE TABLE "rule_sets" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'default',
    "version_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "document" JSONB NOT NULL,
    "created_by" UUID,
    "published_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "rule_sets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rule_sets_brand_id_name_version_no_key" ON "rule_sets"("brand_id", "name", "version_no");
CREATE INDEX "rule_sets_brand_id_name_status_idx" ON "rule_sets"("brand_id", "name", "status");
ALTER TABLE "rule_sets" ADD CONSTRAINT "rule_sets_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
