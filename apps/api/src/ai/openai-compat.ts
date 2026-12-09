/**
 * OpenAI 兼容 HTTP 客户端。
 * 聊天走 Agnes；向量走千问 / 百炼。密钥只从环境读，不写仓库。
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function chatCompletion(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ text: string; model: string; promptTokens: number | null; completionTokens: number | null }> {
  const base = input.baseUrl.replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 12_000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        messages: input.messages,
        max_tokens: input.maxTokens ?? 400,
        temperature: input.temperature ?? 0.2,
        // DeepSeek flash/v4-pro 默认思考模式：短 max_tokens 时 content 常为空，只填 reasoning_content。
        // 客服短回关掉思考，保证 content 有字、延迟更低。
        thinking: { type: "disabled" },
        reasoning_effort: "none",
      }),
      signal: controller.signal,
    });
    const body = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(body.error?.message ?? `聊天模型 HTTP ${response.status}`);
    }
    const message = body.choices?.[0]?.message;
    const text = message?.content?.trim() || message?.reasoning_content?.trim() || "";
    if (!text) throw new Error("聊天模型返回空内容");
    return {
      text,
      model: body.model ?? input.model,
      promptTokens: typeof body.usage?.prompt_tokens === "number" ? body.usage.prompt_tokens : null,
      completionTokens: typeof body.usage?.completion_tokens === "number" ? body.usage.completion_tokens : null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 看图描述（OpenAI 兼容多模态）。
 * 客服场景关掉思考，只要简短中文描述，不定损不定责。
 */
export async function visionDescribe(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  imageUrl: string;
  prompt?: string;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<{ text: string; model: string; promptTokens: number | null; completionTokens: number | null }> {
  const base = input.baseUrl.replace(/\/$/, "");
  const imageUrl = input.imageUrl.trim();
  if (!imageUrl) throw new Error("图片地址为空");
  const prompt =
    input.prompt?.trim() ||
    "请用中文客观描述这张顾客发来的图片里能看到什么（衣物/污渍/标签/包装等）。只描述可见内容，不要判断责任、不要承诺退款或赔偿，不要编造看不清的细节。";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 20_000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
        max_tokens: input.maxTokens ?? 400,
        temperature: 0.1,
        thinking: { type: "disabled" },
        reasoning_effort: "none",
      }),
      signal: controller.signal,
    });
    const body = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(body.error?.message ?? `视觉模型 HTTP ${response.status}`);
    }
    const message = body.choices?.[0]?.message;
    const text = message?.content?.trim() || message?.reasoning_content?.trim() || "";
    if (!text) throw new Error("视觉模型返回空内容");
    return {
      text,
      model: body.model ?? input.model,
      promptTokens: typeof body.usage?.prompt_tokens === "number" ? body.usage.prompt_tokens : null,
      completionTokens: typeof body.usage?.completion_tokens === "number" ? body.usage.completion_tokens : null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 一次最多 10 条，对齐千问 embedding 批量上限。 */
export async function embedTexts(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  texts: string[];
  dimensions?: number;
  timeoutMs?: number;
}): Promise<number[][]> {
  if (input.texts.length === 0) return [];
  const base = input.baseUrl.replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 15_000);
  try {
    const response = await fetch(`${base}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        input: input.texts.length === 1 ? input.texts[0] : input.texts,
        dimensions: input.dimensions ?? 1024,
      }),
      signal: controller.signal,
    });
    const body = (await response.json()) as {
      data?: Array<{ embedding?: number[]; index?: number }>;
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(body.error?.message ?? `向量模型 HTTP ${response.status}`);
    }
    const rows = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (rows.length !== input.texts.length) throw new Error("向量条数与输入不一致");
    return rows.map((row) => {
      if (!row.embedding?.length) throw new Error("向量结果为空");
      return row.embedding;
    });
  } finally {
    clearTimeout(timer);
  }
}

export function vectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}
