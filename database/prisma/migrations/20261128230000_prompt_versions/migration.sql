CREATE TABLE "prompt_versions" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_by" UUID,
    "published_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prompt_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prompt_versions_brand_id_purpose_version_no_key" ON "prompt_versions"("brand_id", "purpose", "version_no");
CREATE INDEX "prompt_versions_brand_id_purpose_status_idx" ON "prompt_versions"("brand_id", "purpose", "status");
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
