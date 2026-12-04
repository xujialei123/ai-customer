/**
 * 日报评论文本。只写自然语言，不回写任何指标数字。
 */
import type { PrismaClient } from "@prisma/client";
import { chatCompletion } from "../ai/openai-compat";

export async function writeDailyReportComment(
  db: PrismaClient,
  input: {
    brandId: string;
    date: string;
    totals: Record<string, unknown>;
    llm: { baseUrl: string; apiKey: string; model: string };
    promptBody?: string | null;
    promptVersionId?: string | null;
  },
): Promise<{ body: string; model_name: string } | null> {
  const statDate = new Date(`${input.date}T00:00:00.000Z`);
  const existing = await db.dailyReportComment.findUnique({
    where: { brandId_statDate: { brandId: input.brandId, statDate } },
  });
  if (existing) return { body: existing.body, model_name: existing.modelName ?? input.llm.model };

  const system = [
    input.promptBody?.trim() || null,
    "你是洗衣品牌客服运营助手。根据下面已经算好的日报数字写一段不超过 120 字的中文评论。",
    "禁止编造新数字，禁止改写已有数字，禁止给出金额或承诺。评论单独存在，不参与任何指标计算。",
  ]
    .filter(Boolean)
    .join("\n");

  const generated = await chatCompletion({
    baseUrl: input.llm.baseUrl,
    apiKey: input.llm.apiKey,
    model: input.llm.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: `日期 ${input.date} 的日报摘要：${JSON.stringify(input.totals)}` },
    ],
    maxTokens: 220,
    temperature: 0.3,
    timeoutMs: 15_000,
  });

  await db.dailyReportComment.create({
    data: {
      brandId: input.brandId,
      statDate,
      body: generated.text,
      promptVersionId: input.promptVersionId ?? null,
      modelName: generated.model,
    },
  });
  return { body: generated.text, model_name: generated.model };
}
