import type { LoggerService, LogLevel } from "@nestjs/common";
import type { AppLogger } from "@aic/logger";

/** 把 Nest 内置 Logger 接到共享 pino。 */
export class NestPinoLogger implements LoggerService {
  private levels: Set<LogLevel> | null = null;

  constructor(private readonly logger: AppLogger) {}

  setLogLevels?(levels: LogLevel[]): void {
    this.levels = new Set(levels);
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("log")) return;
    this.write("info", message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("error")) return;
    this.write("error", message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("warn")) return;
    this.write("warn", message, optionalParams);
  }

  debug?(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("debug")) return;
    this.write("debug", message, optionalParams);
  }

  verbose?(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("verbose")) return;
    this.write("trace", message, optionalParams);
  }

  fatal?(message: unknown, ...optionalParams: unknown[]): void {
    if (!this.allowed("fatal")) return;
    this.write("fatal", message, optionalParams);
  }

  private allowed(level: LogLevel): boolean {
    return this.levels === null || this.levels.has(level);
  }

  private write(
    level: "info" | "error" | "warn" | "debug" | "trace" | "fatal",
    message: unknown,
    optionalParams: unknown[],
  ): void {
    const params = [...optionalParams];
    const context = extractContext(params);
    const err = extractError(message, params);
    const text = formatMessage(message);
    const child = context ? this.logger.child({ context }) : this.logger;
    if (err) child[level]({ err }, text);
    else if (params.length > 0) child[level]({ detail: params }, text);
    else child[level](text);
  }
}

function extractContext(params: unknown[]): string | undefined {
  if (params.length === 0) return undefined;
  const last = params[params.length - 1];
  if (typeof last === "string") {
    params.pop();
    return last;
  }
  return undefined;
}

function extractError(message: unknown, params: unknown[]): Error | undefined {
  if (message instanceof Error) return message;
  const first = params[0];
  if (first instanceof Error) {
    params.shift();
    return first;
  }
  if (typeof first === "string" && first.includes("\n")) {
    params.shift();
    const err = new Error(formatMessage(message));
    err.stack = first;
    return err;
  }
  return undefined;
}

function formatMessage(message: unknown): string {
  if (typeof message === "string") return message;
  if (message instanceof Error) return message.message;
  try {
    return JSON.stringify(message);
  } catch {
    return String(message);
  }
}
