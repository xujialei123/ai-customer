import { Body, Controller, Get, Headers, HttpStatus, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { ApiException } from "../common/api-exception";
import { RequirePermissions } from "../identity/guards";
import { MessageService } from "./message.service";

const noteSchema = z.object({ text: z.string().trim().min(1).max(1000) }).strict();
const closeSchema = z.object({ resolution: z.enum(["resolved", "unresolved"]) }).strict();
const replySchema = z.object({ text: z.string().trim().min(1).max(2000) }).strict();
const ingressSchema = z.object({
  platform_account_id: z.string().uuid(),
  items: z.array(z.object({
    client_item_id: z.string().min(1).max(80),
    platform_message_id: z.string().max(120).nullable().optional(),
    platform_conversation_key: z.string().min(1).max(160),
    platform_customer_key: z.string().min(1).max(160),
    identity_level: z.enum(["strong", "weak", "nickname_only"]),
    nickname: z.string().max(80).nullable().optional(),
    direction: z.enum(["in", "out"]),
    sender_type: z.enum(["customer", "ai", "human", "system_template", "platform_system"]),
    message_type: z.enum(["text", "image", "video", "file", "emoji", "system", "order_card", "unknown"]),
    content_text: z.string().max(2000).nullable().optional(),
    media_url: z.string().url().max(2000).nullable().optional(),
    received_at: z.string().datetime().optional(),
  })).min(1).max(20),
}).strict();

@Controller()
export class MessageController {
  constructor(@Inject(MessageService) private readonly messages: MessageService) {}

  /** 按名字搜客户。手机号不在这个列表里返回。 */
  @Get("customers")
  @RequirePermissions("customer.read")
  customers(@Req() request: Request, @Query("q") q?: string) {
    return this.messages.listCustomers(request.user!, q);
  }

  /** 客户详情。已核验手机号目前仍返回空，避免把还没采集的号码伪装成已有。 */
  @Get("customers/:id")
  @RequirePermissions("customer.read")
  customer(@Param("id") id: string, @Req() request: Request) {
    return this.messages.getCustomer(request.user!, id);
  }

  /** 追加一条客服备注，不覆盖以前的备注。 */
  @Post("customers/:id/notes")
  @RequirePermissions("customer.note")
  note(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.messages.addNote(request.user!, id, noteSchema.parse(body).text);
  }

  /** 拉黑后该客户未关闭的会话都转人工，AI 不再接。 */
  @Post("customers/:id/block")
  @RequirePermissions("customer.block")
  block(@Param("id") id: string, @Req() request: Request) {
    return this.messages.block(request.user!, id);
  }

  /** 工作台队列。scope 决定待接管、我的、AI 或全部进行中。 */
  @Get("conversations")
  @RequirePermissions("conversation.read")
  conversations(@Req() request: Request, @Query("scope") scope?: string) {
    return this.messages.listConversations(request.user!, scope);
  }

  /** 会话头。send_block 有字时工作台不显示发送框。 */
  @Get("conversations/:id")
  @RequirePermissions("conversation.read")
  conversation(@Param("id") id: string, @Req() request: Request) {
    return this.messages.getConversation(request.user!, id);
  }

  /** 按入库顺序返回消息。平台上的显示时间只供对照，不拿来排序。 */
  @Get("conversations/:id/messages")
  @RequirePermissions("conversation.read")
  messageList(@Param("id") id: string, @Req() request: Request) {
    return this.messages.listMessages(request.user!, id);
  }

  /** 生成建议。只写 ai_runs，不创建待发送消息。 */
  @Post("conversations/:id/suggestions")
  @RequirePermissions("conversation.read")
  suggestions(@Param("id") id: string, @Req() request: Request) {
    return this.messages.suggest(request.user!, id);
  }

  /** 记下客服是否会采用。不发送。 */
  @Post("conversations/:id/suggestions/review")
  @RequirePermissions("conversation.reply")
  reviewSuggestion(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = z.object({ adopted: z.boolean(), price_error: z.boolean() }).strict().parse(body);
    return this.messages.reviewSuggestion(request.user!, id, { adopted: input.adopted, priceError: input.price_error });
  }

  /** 接管。接管之后才允许这个客服回复。 */
  @Post("conversations/:id/claim")
  @RequirePermissions("conversation.reply")
  claim(@Param("id") id: string, @Req() request: Request) {
    return this.messages.claim(request.user!, id);
  }

  /** 转交给另一名客服。不写出站。 */
  @Post("conversations/:id/transfer")
  @RequirePermissions("conversation.reply")
  transfer(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = z.object({ user_id: z.string().uuid() }).strict().parse(body);
    return this.messages.transfer(request.user!, id, input.user_id);
  }

  /** 交还 AI。敏感原因必须带说明。 */
  @Post("conversations/:id/return-to-ai")
  @RequirePermissions("conversation.reply")
  returnToAi(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = z.object({ note: z.string().max(200).default("") }).strict().parse(body);
    return this.messages.returnToAi(request.user!, id, input.note);
  }

  /** 人工回复。必须带幂等键，重复提交不会变成两条待发送。 */
  @Post("conversations/:id/messages")
  @RequirePermissions("conversation.reply")
  reply(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 80) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "请带上 Idempotency-Key");
    }
    return this.messages.reply(request.user!, id, replySchema.parse(body).text, idempotencyKey);
  }

  /** 结束会话并写下一次重开该回 AI 还是人工。 */
  @Post("conversations/:id/close")
  @RequirePermissions("conversation.close")
  close(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.messages.close(request.user!, id, closeSchema.parse(body).resolution);
  }

  /** 记下这个客服看到哪一条，用来算未读，不改变会话模式。 */
  @Post("conversations/:id/read")
  @RequirePermissions("conversation.read")
  read(@Param("id") id: string, @Req() request: Request) {
    return this.messages.markRead(request.user!, id);
  }

  /**
   * 开发环境用来验证去重和重开。
   * 生产直接拒绝。页面上不提供伪造客户消息的入口。
   */
  @Post("ingress/messages")
  @RequirePermissions("conversation.read")
  ingress(@Body() body: unknown, @Req() request: Request) {
    const input = ingressSchema.parse(body);
    return this.messages.ingest(
      request.user!,
      input.platform_account_id,
      input.items.map((item) => ({
        clientItemId: item.client_item_id,
        platformMessageId: item.platform_message_id,
        platformConversationKey: item.platform_conversation_key,
        platformCustomerKey: item.platform_customer_key,
        identityLevel: item.identity_level,
        nickname: item.nickname,
        direction: item.direction,
        senderType: item.sender_type,
        messageType: item.message_type,
        contentText: item.content_text,
        mediaUrl: item.media_url,
        receivedAt: item.received_at ? new Date(item.received_at) : new Date(),
      })),
      request.traceId,
    );
  }
}
