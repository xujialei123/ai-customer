-- 值班群机器人：按品牌加密存 Webhook；完整地址不回传前端。
CREATE TABLE "wecom_settings" (
    "brand_id" UUID NOT NULL,
    "webhook_ciphertext" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wecom_settings_pkey" PRIMARY KEY ("brand_id")
);

ALTER TABLE "wecom_settings" ADD CONSTRAINT "wecom_settings_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
