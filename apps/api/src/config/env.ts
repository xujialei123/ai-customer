import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** 从当前目录向上找仓库根的 .env。已经存在的环境变量不覆盖。 */
export function loadDotEnv(): void {
  let dir = process.cwd();
  for (let i = 0; i < 5; i += 1) {
    const path = join(dir, ".env");
    if (existsSync(path)) {
      applyEnvFile(readFileSync(path, "utf8"));
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

function applyEnvFile(text: string): void {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export class AppEnv {
  nodeEnv: "development" | "test" | "production" = "development";
  port = 3000;
  databaseUrl?: string;
  redisUrl?: string;
  jwtSecret?: string;
  jwtRefreshSecret?: string;
  appMasterKey?: string;
  corsOrigin = "http://localhost:5173";
  orderApiBaseUrl?: string;
  orderApiToken?: string;
  orderApiTenantCode?: string;
  /** 值班群机器人。空着时通知只记账，生产启动不因此拒绝。 */
  wecomWebhookUrl?: string;
  /** Agnes 等 OpenAI 兼容聊天。没配时建议走转人工，不编顾客回复。 */
  llmBaseUrl?: string;
  llmApiKey?: string;
  llmModel?: string;
  /** 千问 / 百炼 embeddings。没配时检索退回字面匹配。 */
  embeddingBaseUrl?: string;
  embeddingApiKey?: string;
  embeddingModel?: string;
  embeddingDimensions = 1024;
  /** pino 级别；缺省 development=debug、production=info */
  logLevel?: string;
  /** 日志目录；默认 logs，off 关闭落盘 */
  logDir?: string;
  /** 边端便携 zip 路径；默认仓库/部署根下 artifacts/edge-runtime-win.zip */
  edgeRuntimeZip?: string;
  /** 边端 Windows 安装包 exe；默认 artifacts/AIC-Edge-Setup-x64.exe */
  edgeInstallerExe?: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const nodeEnv = source.NODE_ENV;
  if (nodeEnv !== "development" && nodeEnv !== "test" && nodeEnv !== "production") {
    throw new Error("NODE_ENV 必须是 development、test 或 production");
  }
  const port = Number(source.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) throw new Error("API_PORT 必须是正整数");
  const env = new AppEnv();
  env.nodeEnv = nodeEnv;
  env.port = port;
  env.databaseUrl = emptyToUndefined(source.DATABASE_URL);
  env.redisUrl = emptyToUndefined(source.REDIS_URL);
  env.jwtSecret = emptyToUndefined(source.JWT_SECRET);
  env.jwtRefreshSecret = emptyToUndefined(source.JWT_REFRESH_SECRET);
  env.appMasterKey = emptyToUndefined(source.APP_MASTER_KEY);
  env.corsOrigin = source.CORS_ORIGIN?.trim() || "http://localhost:5173";
  env.orderApiBaseUrl = emptyToUndefined(source.ORDER_API_BASE_URL);
  env.orderApiToken = emptyToUndefined(source.ORDER_API_TOKEN);
  env.orderApiTenantCode = emptyToUndefined(source.ORDER_API_TENANT_CODE);
  env.wecomWebhookUrl = emptyToUndefined(source.WECOM_WEBHOOK_URL);
  env.llmBaseUrl = emptyToUndefined(source.LLM_BASE_URL) ?? "https://api.agnes-ai.cn/v1";
  env.llmApiKey = emptyToUndefined(source.LLM_API_KEY);
  env.llmModel = emptyToUndefined(source.LLM_MODEL) ?? "agnes-3.0-flash";
  env.embeddingBaseUrl = emptyToUndefined(source.EMBEDDING_BASE_URL) ?? "https://dashscope.aliyuncs.com/compatible-mode/v1";
  env.embeddingApiKey = emptyToUndefined(source.EMBEDDING_API_KEY);
  env.embeddingModel = emptyToUndefined(source.EMBEDDING_MODEL) ?? "text-embedding-v3";
  const dims = Number(source.EMBEDDING_DIMENSIONS ?? 1024);
  env.embeddingDimensions = Number.isInteger(dims) && dims > 0 ? dims : 1024;
  env.logLevel = emptyToUndefined(source.LOG_LEVEL);
  env.logDir = source.LOG_DIR !== undefined ? source.LOG_DIR.trim() : undefined;
  env.edgeRuntimeZip = emptyToUndefined(source.EDGE_RUNTIME_ZIP);
  env.edgeInstallerExe = emptyToUndefined(source.EDGE_INSTALLER_EXE);
  return env;
}

/**
 * 生产进程在监听端口之前调用。
 * 缺数据库地址时不能先起来再在健康检查里显示故障，否则会被误当成可接待。
 */
export function assertProductionEnv(env: AppEnv): void {
  if (env.nodeEnv !== "production") return;
  const missing: string[] = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.redisUrl) missing.push("REDIS_URL");
  if (!env.jwtSecret) missing.push("JWT_SECRET");
  if (!env.jwtRefreshSecret) missing.push("JWT_REFRESH_SECRET");
  if (!env.appMasterKey) missing.push("APP_MASTER_KEY");
  if (missing.length > 0) {
    throw new Error(`生产配置缺少 ${missing.join("、")}，进程拒绝启动`);
  }
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
