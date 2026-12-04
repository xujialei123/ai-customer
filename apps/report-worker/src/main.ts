/**
 * 报表进程。
 * 指标仍由 API 按事件重算；这里只补写日报评论文本，不参与数字。
 */
import { createServer } from "node:http";
import { createAppLogger } from "@aic/logger";
import { PrismaClient } from "@prisma/client";
import { METRIC_SCHEMA_VERSION, rollupDaily, type DailyEvent } from "@aic/metrics";
import { assertProductionEnv, loadDotEnv, loadEnv } from "../../api/src/config/env";
import { writeDailyReportComment } from "../../api/src/report/daily-comment";

loadDotEnv();
const env = loadEnv();
assertProductionEnv(env);
const log = createAppLogger({ service: "report-worker", level: env.logLevel, logDir: env.logDir });

const prisma = new PrismaClient();
const port = Number(process.env.REPORT_WORKER_PORT ?? 3922);
let lastComment = { date: null as string | null, wrote: false, at: null as string | null, error: null as string | null };

async function tick() {
  if (!env.llmApiKey) return;
  try {
    const brand = await prisma.brand.findFirst({ where: { status: "active" }, orderBy: { createdAt: "asc" } });
    if (!brand) return;
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const statDate = new Date(`${date}T00:00:00.000Z`);
    const rows = await prisma.businessEvent.findMany({
      where: { brandId: brand.id, statDate },
      select: {
        eventName: true,
        platformCode: true,
        platformAccountId: true,
        platformCustomerKey: true,
        identityStatus: true,
        conversationId: true,
        occurredAt: true,
        storeId: true,
        storeBindSource: true,
        agentUserId: true,
        payload: true,
      },
    });
    const events = rows as DailyEvent[];
    const total = rollupDaily(events);
    const prompt = await prisma.promptVersion.findFirst({
      where: { brandId: brand.id, purpose: "daily_report_comment", status: "active" },
      select: { id: true, body: true },
    });
    const written = await writeDailyReportComment(prisma, {
      brandId: brand.id,
      date,
      totals: { metric_schema_version: METRIC_SCHEMA_VERSION, ...total },
      llm: {
        baseUrl: env.llmBaseUrl ?? "https://api.agnes-ai.cn/v1",
        apiKey: env.llmApiKey,
        model: env.llmModel ?? "agnes-3.0-flash",
      },
      promptBody: prompt?.body,
      promptVersionId: prompt?.id,
    });
    lastComment = {
      date,
      wrote: Boolean(written),
      at: new Date().toISOString(),
      error: null,
    };
  } catch (error) {
    lastComment = {
      ...lastComment,
      at: new Date().toISOString(),
      error: error instanceof Error ? error.message : "unknown",
    };
    log.error({ err: lastComment.error }, "日报评论失败");
  }
}

void tick();
setInterval(() => void tick(), 5 * 60_000);

createServer((_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      data: {
        role: "report-worker",
        status: "running",
        last_comment: lastComment,
        notes: "指标仍由事件重算；评论不参与数字",
      },
      error: null,
    }),
  );
}).listen(port, () => {
  log.info({ port }, "报表 worker 已监听，每 5 分钟尝试写日报评论");
});
