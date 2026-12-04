import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { AppEnv } from "../config/env";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(AppEnv) private readonly env: AppEnv) {
    super(
      env.databaseUrl
        ? { datasources: { db: { url: env.databaseUrl } } }
        : undefined,
    );
  }

  /** 开发机没启动数据库时，健康检查要能返回 down，而不是在启动阶段退出。 */
  async ping(): Promise<"ok" | "down" | "skipped"> {
    if (!this.env.databaseUrl) return "skipped";
    try {
      await this.$queryRaw`SELECT 1`;
      return "ok";
    } catch {
      return "down";
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
