import "reflect-metadata";
import { createAppLogger } from "@aic/logger";
import { RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { NestPinoLogger } from "./common/nest-pino.logger";
import { assertProductionEnv, loadDotEnv, loadEnv } from "./config/env";
import { WorkspaceGateway } from "./realtime/workspace.gateway";

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  assertProductionEnv(env);
  const rootLogger = createAppLogger({
    service: "api",
    level: env.logLevel,
    logDir: env.logDir,
  });
  const nestLogger = new NestPinoLogger(rootLogger);
  const app = await NestFactory.create(AppModule, { bufferLogs: true, logger: nestLogger });
  app.useLogger(nestLogger);
  app.setGlobalPrefix("api/v1", { exclude: [{ path: "health", method: RequestMethod.GET }] });
  app.enableCors({ origin: env.corsOrigin });
  await app.listen(env.port);
  rootLogger.info({ port: env.port }, "API 已监听");
  // 实时通道单独端口。没有推送任务时也保持心跳，方便前端做断线重连。
  app.get(WorkspaceGateway).start();
}

bootstrap().catch((error: unknown) => {
  const bootLog = createAppLogger({ service: "api" });
  bootLog.fatal({ err: error instanceof Error ? error : new Error(String(error)) }, "API 启动失败");
  process.exit(1);
});
