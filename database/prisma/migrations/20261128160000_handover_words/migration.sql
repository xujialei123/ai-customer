-- 转人工词表。迁移时给默认品牌写一版已发布词，避免发布功能上线后原来的词失效。

CREATE TABLE "handover_word_versions" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "words" TEXT[] NOT NULL,
    "published_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "handover_word_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "handover_word_versions_brand_id_version_no_key" ON "handover_word_versions"("brand_id", "version_no");

CREATE INDEX "handover_word_versions_brand_id_status_idx" ON "handover_word_versions"("brand_id", "status");

ALTER TABLE "handover_word_versions" ADD CONSTRAINT "handover_word_versions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "handover_word_versions" ("id", "brand_id", "version_no", "status", "words", "published_at")
SELECT gen_random_uuid(), "id", 1, 'published', ARRAY['投诉','赔偿','退款','补偿','改价','人工','人呢'], CURRENT_TIMESTAMP
FROM "brands"
WHERE "code" = 'default';
