import { Controller, Get, Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis.service";
import { Public } from "../identity/guards";

@Injectable()
export class HealthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  async check(): Promise<{
    status: "ok" | "degraded";
    checks: { api: "ok"; database: string; redis: string };
  }> {
    const [database, redis] = await Promise.all([this.prisma.ping(), this.redis.ping()]);
    const degraded = database === "down" || redis === "down";
    return { status: degraded ? "degraded" : "ok", checks: { api: "ok", database, redis } };
  }
}

@Public()
@Controller("health")
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Get()
  getHealth() {
    return this.health.check();
  }
}
