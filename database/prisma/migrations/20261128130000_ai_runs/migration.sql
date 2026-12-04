-- 一轮建议。同一条顾客消息只保留一条记录，重复打开会话会更新它，不会再写出站。

CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "trigger_message_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "suggestion_text" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_runs_conversation_id_trigger_message_id_key" ON "ai_runs"("conversation_id", "trigger_message_id");

CREATE INDEX "ai_runs_conversation_id_created_at_idx" ON "ai_runs"("conversation_id", "created_at");

ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
