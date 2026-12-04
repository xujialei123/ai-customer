import "reflect-metadata";
import { RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { assertProductionEnv, loadDotEnv, loadEnv } from "./config/env";
import { WorkspaceGateway } from "./realtime/workspace.gateway";

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  assertProductionEnv(env);
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api/v1", { exclude: [{ path: "health", method: RequestMethod.GET }] });
  app.enableCors({ origin: env.corsOrigin });
  await app.listen(env.port);
  console.log(`API 已监听 ${env.port}`);
  // 实时通道单独端口。没有推送任务时也保持心跳，方便前端做断线重连。
  app.get(WorkspaceGateway).start();
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
