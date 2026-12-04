-- 自动回复范围。默认白名单，名单为空时没有客户进入 AI 接待。

CREATE TABLE "ai_reply_policies" (
    "brand_id" UUID NOT NULL,
    "audience" TEXT NOT NULL DEFAULT 'whitelist',
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_reply_policies_pkey" PRIMARY KEY ("brand_id")
);

CREATE TABLE "ai_reply_whitelist" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_reply_whitelist_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_reply_whitelist_brand_id_name_key" ON "ai_reply_whitelist"("brand_id", "name");

ALTER TABLE "ai_reply_policies" ADD CONSTRAINT "ai_reply_policies_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_reply_whitelist" ADD CONSTRAINT "ai_reply_whitelist_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "ai_reply_policies"("brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;
