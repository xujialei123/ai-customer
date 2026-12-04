CREATE TABLE "system_configs" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "system_configs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "system_configs_brand_id_key_key" ON "system_configs"("brand_id", "key");
ALTER TABLE "system_configs" ADD CONSTRAINT "system_configs_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "order_snapshots" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "conversation_id" UUID,
    "provider" TEXT NOT NULL DEFAULT 'yl',
    "external_order_id" TEXT,
    "order_no" TEXT,
    "status_name" TEXT,
    "progress_text" TEXT,
    "amount" DECIMAL(12,2),
    "pickup_store_code" TEXT,
    "return_store_code" TEXT,
    "raw" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "order_snapshots_brand_id_created_at_idx" ON "order_snapshots"("brand_id", "created_at");
CREATE INDEX "order_snapshots_conversation_id_idx" ON "order_snapshots"("conversation_id");
CREATE INDEX "order_snapshots_order_no_idx" ON "order_snapshots"("order_no");
ALTER TABLE "order_snapshots" ADD CONSTRAINT "order_snapshots_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "notification_reads" (
    "user_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_reads_pkey" PRIMARY KEY ("user_id", "notification_id")
);
ALTER TABLE "notification_reads" ADD CONSTRAINT "notification_reads_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "report_exports" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "stat_date" DATE NOT NULL,
    "format" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" UUID NOT NULL,
    "file_name" TEXT,
    "content" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    CONSTRAINT "report_exports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "report_exports_brand_id_created_at_idx" ON "report_exports"("brand_id", "created_at");
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
