ALTER TABLE "platforms" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'builtin';

CREATE TABLE "platform_selector_packs" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "document" JSONB NOT NULL,
    "test_report" JSONB,
    "created_by" UUID,
    "published_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "platform_selector_packs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_selector_packs_brand_id_platform_id_version_no_key" ON "platform_selector_packs"("brand_id", "platform_id", "version_no");
CREATE INDEX "platform_selector_packs_brand_id_platform_id_status_idx" ON "platform_selector_packs"("brand_id", "platform_id", "status");
ALTER TABLE "platform_selector_packs" ADD CONSTRAINT "platform_selector_packs_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "platform_selector_packs" ADD CONSTRAINT "platform_selector_packs_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "platforms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "platform_recording_sessions" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "worker_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'open',
    "current_slot" TEXT,
    "skip_optional" BOOLEAN NOT NULL DEFAULT false,
    "captured" JSONB NOT NULL DEFAULT '{}',
    "page_url" TEXT,
    "url_patterns" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "pack_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "platform_recording_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_recording_sessions_brand_id_status_idx" ON "platform_recording_sessions"("brand_id", "status");
CREATE INDEX "platform_recording_sessions_worker_id_status_idx" ON "platform_recording_sessions"("worker_id", "status");
ALTER TABLE "platform_recording_sessions" ADD CONSTRAINT "platform_recording_sessions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "platform_recording_sessions" ADD CONSTRAINT "platform_recording_sessions_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "platforms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
