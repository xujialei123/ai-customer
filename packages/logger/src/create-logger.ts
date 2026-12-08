import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pino, { type Logger } from "pino";
import pretty from "pino-pretty";

export type AppLogger = Logger;

export type CreateAppLoggerOptions = {
  /** 写入每条日志的 service 字段，也用作落盘文件名 */
  service: string;
  level?: string;
  /** 相对或绝对目录；传入后同时追加写入 `{service}.log`。空字符串 / off 表示不落盘 */
  logDir?: string;
  /** 开发态彩色输出；默认非 production 且 LOG_PRETTY≠0/false 时开启 */
  pretty?: boolean;
  env?: NodeJS.ProcessEnv;
};

type TransportTarget = {
  target: string;
  level?: string;
  options?: Record<string, unknown>;
};

/**
 * 进程级 pino logger：控制台 + 可选文件。
 * 环境变量：LOG_LEVEL、LOG_DIR、LOG_PRETTY。
 *
 * Windows 控制台：pino.transport 走子线程管道时 UTF-8 中文常乱码。
 * 有 TTY 时改用同步 pino-pretty（WriteConsoleW），避免乱码。
 */
export function createAppLogger(options: CreateAppLoggerOptions): AppLogger {
  const env = options.env ?? process.env;
  const nodeEnv = env.NODE_ENV ?? "development";
  const level = normalizeLevel(options.level ?? env.LOG_LEVEL ?? (nodeEnv === "production" ? "info" : "debug"));
  const logDir = resolveLogDir(options.logDir, env.LOG_DIR);
  const prettyEnabled = options.pretty ?? wantPretty(nodeEnv, env.LOG_PRETTY);
  const useSyncPretty = prettyEnabled && Boolean(process.stdout.isTTY);

  const base = {
    level,
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: ["req.headers.authorization", "password", "token", "apiKey", "api_key", "*.password", "*.token"],
      remove: true,
    },
  };

  if (useSyncPretty) {
    const streams: pino.StreamEntry[] = [
      {
        level: level as pino.Level,
        stream: pretty({
          colorize: true,
          translateTime: "SYS:yyyy-mm-dd HH:MM:ss.l",
          ignore: "pid,hostname",
          singleLine: false,
          sync: true,
          destination: 1,
        }),
      },
    ];
    if (logDir) {
      mkdirSync(logDir, { recursive: true });
      streams.push({
        level: level as pino.Level,
        stream: pino.destination({
          dest: join(logDir, `${safeFileName(options.service)}.log`),
          append: true,
          mkdir: true,
          sync: true,
        }),
      });
    }
    return pino(base, pino.multistream(streams));
  }

  const targets: TransportTarget[] = [];
  if (prettyEnabled) {
    targets.push({
      target: "pino-pretty",
      level,
      options: {
        colorize: true,
        translateTime: "SYS:yyyy-mm-dd HH:MM:ss.l",
        ignore: "pid,hostname",
        singleLine: false,
      },
    });
  } else {
    targets.push({
      target: "pino/file",
      level,
      options: { destination: 1 },
    });
  }

  if (logDir) {
    mkdirSync(logDir, { recursive: true });
    targets.push({
      target: "pino/file",
      level,
      options: {
        destination: join(logDir, `${safeFileName(options.service)}.log`),
        mkdir: true,
        append: true,
      },
    });
  }

  return pino(base, pino.transport({ targets }));
}

function wantPretty(nodeEnv: string, raw: string | undefined): boolean {
  const value = (raw ?? "").trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(value)) return false;
  if (["1", "true", "yes", "on"].includes(value)) return true;
  return nodeEnv !== "production";
}

function resolveLogDir(explicit: string | undefined, fromEnv: string | undefined): string | undefined {
  const raw = explicit !== undefined ? explicit : fromEnv;
  if (raw === undefined) return "logs";
  const trimmed = raw.trim();
  if (!trimmed || ["off", "false", "0", "none"].includes(trimmed.toLowerCase())) return undefined;
  return trimmed;
}

function normalizeLevel(raw: string): string {
  const level = raw.trim().toLowerCase();
  const allowed = new Set(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);
  if (allowed.has(level)) return level;
  return "info";
}

function safeFileName(service: string): string {
  return service.replace(/[^a-zA-Z0-9._-]+/g, "-") || "app";
}
