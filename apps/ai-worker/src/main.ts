/**
 * AI 轮次消费者入口。
 * 第一期先做知识到期下线；完整队列消费仍未接上，不创建发送任务。
 */
import { createServer } from "node:http";
import { createAppLogger } from "@aic/logger";
import { PrismaClient } from "@prisma/client";
import { assertProductionEnv, loadDotEnv, loadEnv } from "../../api/src/config/env";
import { expireKnowledgeVersions } from "../../api/src/knowledge/expire";

loadDotEnv();
const env = loadEnv();
assertProductionEnv(env);
const log = createAppLogger({ service: "ai-worker", level: env.logLevel, logDir: env.logDir });

const prisma = new PrismaClient();
const port = Number(process.env.AI_WORKER_PORT ?? 3921);
let lastExpire = { expired_versions: 0, chunks_disabled: 0, at: null as string | null };

async function tick() {
  try {
    const result = await expireKnowledgeVersions(prisma);
    lastExpire = { ...result, at: new Date().toISOString() };
    if (result.expired_versions > 0) {
      log.info(
        { expired_versions: result.expired_versions, chunks_disabled: result.chunks_disabled },
        "知识到期下线",
      );
    }
  } catch (error) {
    log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "知识到期任务失败");
  }
}

void tick();
setInterval(() => void tick(), 60_000);

createServer((_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      data: {
        role: "ai-worker",
        status: "running",
        queue: "not_connected",
        last_expire: lastExpire,
        auto_send_enabled: false,
      },
      error: null,
    }),
  );
}).listen(port, () => {
  log.info({ port }, "AI worker 已监听，每分钟检查知识有效期");
});
