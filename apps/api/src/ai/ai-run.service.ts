import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";
import { ReplyPolicyService } from "../settings/reply-policy.service";

@Injectable()
export class AiRunService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReplyPolicyService) private readonly replyPolicy: ReplyPolicyService,
  ) {}

  async list(
    actor: AuthUser,
    input: { conversationId?: string; status?: string; limit?: number },
  ) {
    const rows = await this.prisma.aiRun.findMany({
      where: {
        conversation: { brandId: actor.brandId },
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(input.limit ?? 50, 100),
      select: {
        id: true,
        conversationId: true,
        purpose: true,
        status: true,
        reason: true,
        wouldAutoSend: true,
        adopted: true,
        priceFlagged: true,
        modelName: true,
        promptTokens: true,
        completionTokens: true,
        durationMs: true,
        timing: true,
        createdAt: true,
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        conversation_id: row.conversationId,
        purpose: row.purpose,
        status: row.status,
        reason: row.reason,
        would_auto_send: row.wouldAutoSend,
        adopted: row.adopted,
        price_flagged: row.priceFlagged,
        model_name: row.modelName,
        prompt_tokens: row.promptTokens,
        completion_tokens: row.completionTokens,
        duration_ms: row.durationMs,
        timing: row.timing,
        created_at: row.createdAt,
      })),
      auto_send_enabled: await this.replyPolicy.isAutoSendEnabled(actor.brandId),
    };
  }

  async get(actor: AuthUser, id: string) {
    const row = await this.prisma.aiRun.findFirst({
      where: { id, conversation: { brandId: actor.brandId } },
    });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "运行记录不存在");
    return {
      id: row.id,
      conversation_id: row.conversationId,
      trigger_message_id: row.triggerMessageId,
      purpose: row.purpose,
      status: row.status,
      reason: row.reason,
      suggestion_text: row.suggestionText,
      would_auto_send: row.wouldAutoSend,
      adopted: row.adopted,
      price_flagged: row.priceFlagged,
      prompt_version_id: row.promptVersionId,
      model_name: row.modelName,
      prompt_tokens: row.promptTokens,
      completion_tokens: row.completionTokens,
      duration_ms: row.durationMs,
      timing: row.timing,
      guard_result: row.guardResult,
      cited_chunk_ids: row.citedChunkIds,
      created_at: row.createdAt,
      auto_send_enabled: await this.replyPolicy.isAutoSendEnabled(actor.brandId),
    };
  }
}
