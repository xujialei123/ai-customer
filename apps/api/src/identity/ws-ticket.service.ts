import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { RedisService } from "../common/redis.service";

const TTL_SECONDS = 30;

@Injectable()
export class WsTicketService {
  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  async issue(actor: AuthUser) {
    const ticket = randomUUID();
    const payload = JSON.stringify({ userId: actor.id, brandId: actor.brandId });
    const ok = await this.redis.setex(`ws_ticket:${ticket}`, TTL_SECONDS, payload);
    if (!ok) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "redis_unavailable", "换票需要 Redis，当前不可用");
    }
    return { ticket, expires_in: TTL_SECONDS };
  }

  /** 校验并立刻作废。失败返回 null。 */
  async consume(ticket: string): Promise<{ userId: string; brandId: string } | null> {
    const raw = await this.redis.getdel(`ws_ticket:${ticket}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { userId?: string; brandId?: string };
      if (!parsed.userId || !parsed.brandId) return null;
      return { userId: parsed.userId, brandId: parsed.brandId };
    } catch {
      return null;
    }
  }
}
