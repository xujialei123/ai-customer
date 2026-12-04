import { Body, Controller, Get, Inject, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import type { OrderLookup } from "@aic/contracts";
import { RequirePermissions } from "../identity/guards";
import { PrismaService } from "../common/prisma.service";
import { OrderService } from "./order.service";

const searchSchema = z
  .object({
    key: z.enum(["laundry_order_no", "phone", "phone_and_suffix"]),
    order_no: z.string().trim().max(64).optional(),
    phone: z.string().trim().max(20).optional(),
    order_no_suffix: z.string().regex(/^\d{4}$/).optional(),
    conversation_id: z.string().uuid().optional(),
    // 原因可选；空串当成未填。
    reason: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().max(200, "查询原因过长").optional(),
    ),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.key === "laundry_order_no" && !input.order_no) {
      context.addIssue({ code: "custom", message: "请填写洗衣单号", path: ["order_no"] });
    }
    if (input.key !== "laundry_order_no" && !input.phone) {
      context.addIssue({ code: "custom", message: "请填写手机号", path: ["phone"] });
    }
    if (input.key === "phone_and_suffix" && !input.order_no_suffix) {
      context.addIssue({ code: "custom", message: "请填写单号后 4 位", path: ["order_no_suffix"] });
    }
  });

@Controller("orders")
export class OrderController {
  constructor(
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Post("search")
  @RequirePermissions("order.read")
  search(@Body() body: unknown, @Req() request: Request) {
    const input = searchSchema.parse(body);
    return this.orders.search(request.user!, toLookup(input), {
      conversationId: input.conversation_id,
      reason: input.reason,
    });
  }

  /** 本品牌已落库的只读快照。没有订单凭证时列表为空。 */
  @Get("snapshots")
  @RequirePermissions("order.read")
  async snapshots(@Req() request: Request, @Query("conversation_id") conversationId?: string) {
    const rows = await this.prisma.orderSnapshot.findMany({
      where: {
        brandId: request.user!.brandId,
        ...(conversationId ? { conversationId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        conversation_id: row.conversationId,
        order_no: row.orderNo,
        status_name: row.statusName,
        progress_text: row.progressText,
        amount: row.amount?.toString() ?? null,
        pickup_store_code: row.pickupStoreCode,
        created_at: row.createdAt,
      })),
    };
  }
}

function toLookup(input: z.infer<typeof searchSchema>): OrderLookup {
  if (input.key === "laundry_order_no") {
    return { key: "laundry_order_no", orderNo: input.order_no! };
  }
  if (input.key === "phone") return { key: "phone", phone: input.phone! };
  return { key: "phone_and_suffix", phone: input.phone!, orderNoSuffix: input.order_no_suffix! };
}
