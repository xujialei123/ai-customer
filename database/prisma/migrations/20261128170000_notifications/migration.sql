-- 企业微信通知记账。没配 Webhook 时状态写 unsent，不能当成已经发到群里。

CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "dedup_key" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "template_code" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "response_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notifications_dedup_key_channel_key" ON "notifications"("dedup_key", "channel");

CREATE INDEX "notifications_brand_id_created_at_idx" ON "notifications"("brand_id", "created_at");

CREATE INDEX "notification_deliveries_notification_id_attempt_idx" ON "notification_deliveries"("notification_id", "attempt");

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
