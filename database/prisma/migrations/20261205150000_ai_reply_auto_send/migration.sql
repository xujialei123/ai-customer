-- 白名单自动发送闸门改由管理端配置，默认关闭。
ALTER TABLE "ai_reply_policies"
  ADD COLUMN IF NOT EXISTS "auto_send_enabled" BOOLEAN NOT NULL DEFAULT false;
