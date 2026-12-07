import { Inject, Injectable } from "@nestjs/common";
import { webhookTail } from "@aic/contracts";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { retryWecomFailures } from "./enqueue";
import { AppEnv } from "../config/env";

@Injectable()
export class NotifyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppEnv) private readonly env: AppEnv,
  ) {}

  /** 只告诉页面有没有配、末四位是什么。完整地址不返回。 */
  settings() {
    return { configured: Boolean(this.env.wecomWebhookUrl), tail: webhookTail(this.env.wecomWebhookUrl) };
  }

  /** 通知中心。先补投到点的失败，再列出。状态 unsent 表示没发到群里。 */
  async list(actor: AuthUser) {
    await retryWecomFailures(this.prisma, { brandId: actor.brandId, webhookUrl: this.env.wecomWebhookUrl });
    const rows = await this.prisma.notification.findMany({
      where: { brandId: actor.brandId, channel: "wecom" },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        deliveries: { orderBy: { attempt: "asc" } },
        reads: { where: { userId: actor.id }, take: 1 },
      },
    });
    return {
      items: rows.map((row) => {
        const payload = row.payload as { markdown?: string; conversation_id?: string };
        return {
          id: row.id,
          status: row.status,
          template_code: row.templateCode,
          conversation_id: payload.conversation_id ?? null,
          markdown: payload.markdown ?? "",
          created_at: row.createdAt,
          read: row.reads.length > 0,
          read_at: row.reads[0]?.readAt ?? null,
          deliveries: row.deliveries.map((item) => ({ attempt: item.attempt, status: item.status, response_code: item.responseCode })),
        };
      }),
    };
  }

  async markRead(actor: AuthUser, notificationId: string) {
    const row = await this.prisma.notification.findFirst({
      where: { id: notificationId, brandId: actor.brandId },
      select: { id: true },
    });
    if (!row) return { ok: false };
    await this.prisma.notificationRead.upsert({
      where: { userId_notificationId: { userId: actor.id, notificationId } },
      create: { userId: actor.id, notificationId },
      update: { readAt: new Date() },
    });
    return { ok: true };
  }
}
