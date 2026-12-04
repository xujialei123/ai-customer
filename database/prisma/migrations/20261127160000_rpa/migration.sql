-- 边端、账号租约、发送任务。幂等键只在有值时唯一，避免空任务互相挡住。

ALTER TABLE "messages" ADD COLUMN "claimed_at" TIMESTAMPTZ(6);

CREATE TABLE "rpa_workers" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'active',
    "hostname" TEXT NOT NULL DEFAULT '',
    "version" TEXT NOT NULL DEFAULT '',
    "desired_version" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'offline',
    "enrollment_token_hash" TEXT,
    "credential_hash" TEXT,
    "last_heartbeat_at" TIMESTAMPTZ(6),
    "cpu_percent" DECIMAL(5,2),
    "memory_percent" DECIMAL(5,2),
    "contract_version" TEXT NOT NULL DEFAULT '',
    "send_tasks_accepted" BOOLEAN NOT NULL DEFAULT false,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rpa_workers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "account_session_leases" (
    "platform_account_id" UUID NOT NULL,
    "worker_id" UUID NOT NULL,
    "lease_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "acquired_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "account_session_leases_pkey" PRIMARY KEY ("platform_account_id")
);

CREATE TABLE "rpa_tasks" (
    "id" UUID NOT NULL,
    "platform_account_id" UUID NOT NULL,
    "worker_id" UUID,
    "message_id" UUID,
    "task_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "idempotency_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "lease_expires_at" TIMESTAMPTZ(6),
    "error_code" TEXT,
    "screenshot_object_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rpa_tasks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rpa_workers_brand_id_code_key" ON "rpa_workers"("brand_id", "code");
CREATE INDEX "rpa_workers_status_idx" ON "rpa_workers"("status");
CREATE UNIQUE INDEX "rpa_workers_credential_uid" ON "rpa_workers"("credential_hash") WHERE "credential_hash" IS NOT NULL;

CREATE INDEX "account_session_leases_worker_id_idx" ON "account_session_leases"("worker_id");

CREATE INDEX "rpa_tasks_status_created_at_idx" ON "rpa_tasks"("status", "created_at");
CREATE INDEX "rpa_tasks_platform_account_id_status_idx" ON "rpa_tasks"("platform_account_id", "status");
CREATE UNIQUE INDEX "rpa_tasks_idempotency_uid" ON "rpa_tasks"("idempotency_key") WHERE "idempotency_key" IS NOT NULL;

ALTER TABLE "rpa_workers" ADD CONSTRAINT "rpa_workers_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "account_session_leases" ADD CONSTRAINT "account_session_leases_platform_account_id_fkey" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "account_session_leases" ADD CONSTRAINT "account_session_leases_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "rpa_workers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rpa_tasks" ADD CONSTRAINT "rpa_tasks_platform_account_id_fkey" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rpa_tasks" ADD CONSTRAINT "rpa_tasks_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "rpa_workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "rpa_tasks" ADD CONSTRAINT "rpa_tasks_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "platform_accounts" ADD CONSTRAINT "platform_accounts_bound_worker_id_fkey" FOREIGN KEY ("bound_worker_id") REFERENCES "rpa_workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
