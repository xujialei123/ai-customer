import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { PrismaService } from "../common/prisma.service";

@Controller()
export class TakeoverController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** 接管队列一览。认领仍走会话 claim，避免两套状态机。 */
  @Get("takeovers")
  @RequirePermissions("conversation.read")
  async list(@Req() request: Request, @Query("status") status?: string) {
    const actor = request.user!;
    const rows = await this.prisma.takeoverTask.findMany({
      where: {
        conversation: { brandId: actor.brandId },
        ...(status ? { status } : { status: { in: ["waiting", "processing"] } }),
      },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      take: 100,
      include: {
        conversation: {
          select: {
            id: true,
            serviceMode: true,
            identityStatus: true,
            summaryText: true,
            lastInboundAt: true,
            customer: { select: { displayName: true } },
            account: { include: { platform: { select: { code: true } } } },
          },
        },
        assignee: { select: { id: true, name: true } },
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        reason_code: row.reasonCode,
        priority: row.priority,
        conversation_id: row.conversationId,
        customer_name: row.conversation.customer.displayName,
        platform_code: row.conversation.account.platform.code,
        identity_status: row.conversation.identityStatus,
        service_mode: row.conversation.serviceMode,
        summary_text: row.conversation.summaryText,
        last_inbound_at: row.conversation.lastInboundAt,
        assignee: row.assignee ? { id: row.assignee.id, name: row.assignee.name } : null,
        claimed_at: row.claimedAt,
        created_at: row.createdAt,
      })),
    };
  }
}
