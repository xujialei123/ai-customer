CREATE TABLE "llm_providers" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "base_url" TEXT NOT NULL,
    "api_key_ciphertext" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "llm_providers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "llm_providers_brand_id_idx" ON "llm_providers"("brand_id");
ALTER TABLE "llm_providers" ADD CONSTRAINT "llm_providers_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "llm_models" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "model_name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "input_price" DECIMAL(12,6),
    "output_price" DECIMAL(12,6),
    "timeout_ms" INTEGER NOT NULL DEFAULT 12000,
    "dimensions" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "llm_models_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "llm_models_brand_id_purpose_idx" ON "llm_models"("brand_id", "purpose");
CREATE INDEX "llm_models_provider_id_idx" ON "llm_models"("provider_id");
CREATE UNIQUE INDEX "llm_models_brand_purpose_default_uidx" ON "llm_models"("brand_id", "purpose") WHERE "is_default" = true;
ALTER TABLE "llm_models" ADD CONSTRAINT "llm_models_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "llm_models" ADD CONSTRAINT "llm_models_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "llm_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
