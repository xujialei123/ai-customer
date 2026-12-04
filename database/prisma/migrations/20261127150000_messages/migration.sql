-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "customer_no" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "verified_phone_cipher" TEXT,
    "verified_phone_hmac" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "merged_into_customer_id" UUID,
    "first_inbound_at" TIMESTAMPTZ(6),
    "last_inbound_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_platform_identities" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "platform_account_id" UUID NOT NULL,
    "platform_customer_key" TEXT NOT NULL,
    "key_source" TEXT NOT NULL,
    "confidence" DECIMAL(4,3) NOT NULL,
    "identity_status" TEXT NOT NULL,
    "nickname" TEXT,
    "avatar_object_key" TEXT,
    "profile_raw" JSONB,
    "first_inbound_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_platform_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_tag_links" (
    "customer_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_tag_links_pkey" PRIMARY KEY ("customer_id","tag_id")
);

-- CreateTable
CREATE TABLE "customer_notes" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "platform_account_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "identity_id" UUID NOT NULL,
    "platform_conversation_key" TEXT NOT NULL,
    "identity_status" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL DEFAULT 'open',
    "service_mode" TEXT NOT NULL DEFAULT 'ai',
    "resolution" TEXT,
    "close_reason" TEXT,
    "reopen_policy" TEXT NOT NULL DEFAULT 'ai',
    "assignee_user_id" UUID,
    "store_id" UUID,
    "store_bind_source" TEXT NOT NULL DEFAULT 'none',
    "store_bind_confidence" TEXT NOT NULL DEFAULT 'none',
    "version" INTEGER NOT NULL DEFAULT 1,
    "last_seq" BIGINT NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMPTZ(6),
    "last_inbound_at" TIMESTAMPTZ(6),
    "summary_text" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_state_logs" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "from_lifecycle" TEXT,
    "to_lifecycle" TEXT NOT NULL,
    "from_mode" TEXT,
    "to_mode" TEXT NOT NULL,
    "reason_code" TEXT NOT NULL,
    "operator_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_state_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_reads" (
    "user_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "last_read_seq" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversation_reads_pkey" PRIMARY KEY ("user_id","conversation_id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "platform_account_id" UUID NOT NULL,
    "platform_message_id" TEXT,
    "platform_conversation_key" TEXT NOT NULL,
    "customer_id" UUID,
    "direction" TEXT NOT NULL,
    "sender_type" TEXT NOT NULL,
    "sender_user_id" UUID,
    "message_type" TEXT NOT NULL,
    "content_text" TEXT,
    "content_normalized" TEXT,
    "seq" BIGINT NOT NULL,
    "dedup_fingerprint" TEXT NOT NULL,
    "reply_to_message_id" UUID,
    "expires_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "delivery_status" TEXT NOT NULL,
    "platform_sent_at" TIMESTAMPTZ(6),
    "time_precision" TEXT,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "idempotency_key" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" TEXT,
    "identity_confidence" DECIMAL(4,3),
    "raw_payload" JSONB,
    "trace_id" TEXT,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "takeover_tasks" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "reason_code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "assigned_by" UUID,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "assignee_user_id" UUID,
    "claimed_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "completion_action" TEXT,
    "trigger_message_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "takeover_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_events" (
    "id" UUID NOT NULL,
    "event_name" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "stat_date" DATE NOT NULL,
    "brand_id" UUID NOT NULL,
    "platform_code" TEXT,
    "platform_account_id" UUID,
    "conversation_id" UUID,
    "customer_id" UUID,
    "platform_customer_key" TEXT,
    "identity_status" TEXT,
    "store_id" UUID,
    "store_bind_source" TEXT,
    "agent_user_id" UUID,
    "payload" JSONB NOT NULL,

    CONSTRAINT "business_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customers_customer_no_key" ON "customers"("customer_no");

-- CreateIndex
CREATE INDEX "customers_verified_phone_hmac_idx" ON "customers"("verified_phone_hmac");

-- CreateIndex
CREATE INDEX "customers_last_inbound_at_idx" ON "customers"("last_inbound_at");

-- CreateIndex
CREATE INDEX "customer_platform_identities_customer_id_idx" ON "customer_platform_identities"("customer_id");

-- CreateIndex
CREATE INDEX "customer_platform_identities_identity_status_idx" ON "customer_platform_identities"("identity_status");

-- CreateIndex
CREATE UNIQUE INDEX "customer_platform_identities_platform_account_id_platform_c_key" ON "customer_platform_identities"("platform_account_id", "platform_customer_key");

-- CreateIndex
CREATE UNIQUE INDEX "tags_brand_id_name_key" ON "tags"("brand_id", "name");

-- CreateIndex
CREATE INDEX "customer_notes_customer_id_created_at_idx" ON "customer_notes"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "conversations_service_mode_last_inbound_at_idx" ON "conversations"("service_mode", "last_inbound_at");

-- CreateIndex
CREATE INDEX "conversations_assignee_user_id_lifecycle_idx" ON "conversations"("assignee_user_id", "lifecycle");

-- CreateIndex
CREATE INDEX "conversations_store_id_idx" ON "conversations"("store_id");

-- CreateIndex
CREATE INDEX "conversations_customer_id_idx" ON "conversations"("customer_id");

-- CreateIndex
CREATE INDEX "conversation_state_logs_conversation_id_created_at_idx" ON "conversation_state_logs"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_dedup_fingerprint_idx" ON "messages"("dedup_fingerprint");

-- CreateIndex
CREATE INDEX "messages_conversation_id_seq_idx" ON "messages"("conversation_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "messages_conversation_id_seq_key" ON "messages"("conversation_id", "seq");

-- CreateIndex
CREATE INDEX "takeover_tasks_status_created_at_idx" ON "takeover_tasks"("status", "created_at");

-- CreateIndex
CREATE INDEX "takeover_tasks_assignee_user_id_status_idx" ON "takeover_tasks"("assignee_user_id", "status");

-- CreateIndex
CREATE INDEX "business_events_stat_date_event_name_idx" ON "business_events"("stat_date", "event_name");

-- CreateIndex
CREATE INDEX "business_events_conversation_id_idx" ON "business_events"("conversation_id");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_merged_into_customer_id_fkey" FOREIGN KEY ("merged_into_customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_platform_identities" ADD CONSTRAINT "customer_platform_identities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_platform_identities" ADD CONSTRAINT "customer_platform_identities_platform_account_id_fkey" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tags" ADD CONSTRAINT "tags_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_tag_links" ADD CONSTRAINT "customer_tag_links_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_tag_links" ADD CONSTRAINT "customer_tag_links_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_platform_account_id_fkey" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_platform_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_assignee_user_id_fkey" FOREIGN KEY ("assignee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_state_logs" ADD CONSTRAINT "conversation_state_logs_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_reads" ADD CONSTRAINT "conversation_reads_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_platform_account_id_fkey" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "takeover_tasks" ADD CONSTRAINT "takeover_tasks_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "takeover_tasks" ADD CONSTRAINT "takeover_tasks_assignee_user_id_fkey" FOREIGN KEY ("assignee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_events" ADD CONSTRAINT "business_events_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 开放会话在同一平台会话键上唯一。关闭后可以留下历史，再重开同一行。
CREATE UNIQUE INDEX "conversations_open_key_uid" ON "conversations" ("platform_account_id", "platform_conversation_key") WHERE "lifecycle" = 'open';

-- 平台消息编号只在非空时唯一。指纹不加唯一约束。
CREATE UNIQUE INDEX "messages_platform_message_uid" ON "messages" ("platform_account_id", "platform_message_id") WHERE "platform_message_id" IS NOT NULL;

-- 同一条入站最多一条 AI 或模板出站。
CREATE UNIQUE INDEX "messages_ai_reply_uid" ON "messages" ("reply_to_message_id") WHERE "direction" = 'out' AND "sender_type" IN ('ai', 'system_template') AND "reply_to_message_id" IS NOT NULL;

CREATE UNIQUE INDEX "messages_idempotency_uid" ON "messages" ("idempotency_key") WHERE "idempotency_key" IS NOT NULL;

-- 同一会话同时只能有一条未完成接管。
CREATE UNIQUE INDEX "takeover_tasks_open_uid" ON "takeover_tasks" ("conversation_id") WHERE "status" IN ('waiting', 'processing');

