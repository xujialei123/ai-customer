CREATE TABLE "agent_profiles" (
    "user_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "presence" TEXT NOT NULL DEFAULT 'offline',
    "max_concurrent" INTEGER NOT NULL DEFAULT 10,
    "last_seen_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "agent_profiles_pkey" PRIMARY KEY ("user_id")
);

CREATE INDEX "agent_profiles_brand_id_presence_idx" ON "agent_profiles"("brand_id", "presence");
ALTER TABLE "agent_profiles" ADD CONSTRAINT "agent_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "agent_status_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "from_presence" TEXT,
    "to_presence" TEXT NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_status_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "agent_status_logs_user_id_changed_at_idx" ON "agent_status_logs"("user_id", "changed_at");
ALTER TABLE "agent_status_logs" ADD CONSTRAINT "agent_status_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "health_snapshots" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "health_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "health_snapshots_brand_id_kind_created_at_idx" ON "health_snapshots"("brand_id", "kind", "created_at");
ALTER TABLE "health_snapshots" ADD CONSTRAINT "health_snapshots_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
