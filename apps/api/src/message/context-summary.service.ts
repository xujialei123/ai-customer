import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  CONTEXT_SUMMARY_MAX_CHARS,
  buildContextSummaryUserPrompt,
  contextSummarySystemPrompt,
  scrubPlatformNames,
  shouldRefreshContextSummary,
} from "@aic/contracts";
import { chatCompletion } from "../ai/openai-compat";
import { LlmConfigService } from "../ai/llm-config.service";
import { PromptService } from "../ai/prompt.service";
import { PrismaService } from "../common/prisma.service";

/**
 * 本会话滚动摘要：压缩比最近原文窗口更早的历史。
 * 不跨会话；失败不抛到主链路。
 */
@Injectable()
export class ContextSummaryService {
  private readonly log = new Logger(ContextSummaryService.name);
  private readonly inflight = new Set<string>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LlmConfigService) private readonly llm: LlmConfigService,
    @Inject(PromptService) private readonly prompts: PromptService,
  ) {}

  /** 入站后非阻塞；满 everyN 条才真正打模型。 */
  scheduleIfNeeded(conversationId: string): void {
    void this.refresh(conversationId, { force: false }).catch((error) => {
      this.log.warn(`滚动摘要失败：${error instanceof Error ? error.message : "unknown"}`);
    });
  }

  /** 关闭会话时强制再压一次（有新内容才写）。 */
  scheduleOnClose(conversationId: string): void {
    void this.refresh(conversationId, { force: true }).catch((error) => {
      this.log.warn(`关闭摘要失败：${error instanceof Error ? error.message : "unknown"}`);
    });
  }

  async refresh(conversationId: string, opts: { force?: boolean } = {}): Promise<void> {
    if (this.inflight.has(conversationId)) return;
    this.inflight.add(conversationId);
    try {
      const conversation = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        select: {
          id: true,
          brandId: true,
          lastSeq: true,
          contextSummary: true,
          contextSummaryThruSeq: true,
        },
      });
      if (!conversation) return;
      const lastSeq = Number(conversation.lastSeq);
      const thruSeq = conversation.contextSummaryThruSeq == null ? 0 : Number(conversation.contextSummaryThruSeq);
      if (
        !shouldRefreshContextSummary({
          lastSeq,
          thruSeq: conversation.contextSummaryThruSeq,
          force: opts.force,
        })
      ) {
        return;
      }
      if (lastSeq <= thruSeq) return;

      const endpoint = await this.llm.resolve(conversation.brandId, "summary");
      if (!endpoint.configured || !endpoint.apiKey || !endpoint.baseUrl || !endpoint.model) {
        this.log.debug(`会话 ${conversationId} 无 summary/generator，跳过摘要`);
        return;
      }

      const rows = await this.prisma.message.findMany({
        where: {
          conversationId,
          seq: { gt: thruSeq, lte: lastSeq },
        },
        orderBy: { seq: "asc" },
        select: { direction: true, senderType: true, contentText: true, seq: true },
      });
      const newLines = rows
        .map((row) => labelLine(row))
        .filter((line): line is string => Boolean(line));
      if (newLines.length === 0 && !conversation.contextSummary?.trim()) return;

      const custom = await this.prompts.active(conversation.brandId, "summary");
      const system = [custom?.body.trim() || null, contextSummarySystemPrompt()].filter(Boolean).join("\n\n");
      const user = buildContextSummaryUserPrompt({
        previousSummary: conversation.contextSummary,
        newLines,
      });
      const generated = await chatCompletion({
        baseUrl: endpoint.baseUrl,
        apiKey: endpoint.apiKey,
        model: endpoint.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        maxTokens: 600,
        temperature: 0.1,
        timeoutMs: Math.min(endpoint.timeoutMs, 12_000),
      });
      const text = scrubPlatformNames(generated.text).trim().slice(0, CONTEXT_SUMMARY_MAX_CHARS);
      if (!text) return;

      await this.prisma.conversation.update({
        where: { id: conversationId },
        data: {
          contextSummary: text,
          contextSummaryThruSeq: BigInt(lastSeq),
          contextSummaryAt: new Date(),
        },
      });
    } finally {
      this.inflight.delete(conversationId);
    }
  }
}

function labelLine(row: {
  direction: string;
  senderType: string;
  contentText: string | null;
}): string | null {
  const text = row.contentText?.trim();
  if (!text) return null;
  if (row.direction === "in" || row.senderType === "customer") return `顾客：${text}`;
  if (row.senderType === "ai" || row.senderType === "system_template") return `AI：${text}`;
  if (row.senderType === "human") return `人工客服：${text}`;
  return null;
}
