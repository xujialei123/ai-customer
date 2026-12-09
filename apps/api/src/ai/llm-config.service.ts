import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ApiException } from "../common/api-exception";
import type { AuthUser } from "../common/request-context";
import { PrismaService } from "../common/prisma.service";
import { maskSecret, openSecret, sealSecret } from "../common/secret-cipher";
import { AppEnv } from "../config/env";
import { ReplyPolicyService } from "../settings/reply-policy.service";
import { chatCompletion, embedTexts } from "./openai-compat";

export const LLM_PURPOSES = ["planner", "generator", "vision", "embedding", "rerank", "summary"] as const;
export type LlmPurpose = (typeof LLM_PURPOSES)[number];

export interface ResolvedLlmEndpoint {
  configured: boolean;
  source: "database" | "env";
  baseUrl: string | null;
  model: string | null;
  apiKey: string | null;
  apiKeyMasked: string | null;
  timeoutMs: number;
  dimensions: number;
  modelId: string | null;
  providerId: string | null;
}

export interface LlmProbeResult {
  ok: boolean;
  purpose: string;
  model: string | null;
  base_url: string | null;
  source: "database" | "env";
  latency_ms: number;
  detail: string;
}

@Injectable()
export class LlmConfigService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppEnv) private readonly env: AppEnv,
    @Inject(ReplyPolicyService) private readonly replyPolicy: ReplyPolicyService,
  ) {}

  async listProviders(actor: AuthUser) {
    await this.materializeEnvEndpoints(actor.brandId);
    const rows = await this.prisma.llmProvider.findMany({
      where: { brandId: actor.brandId },
      orderBy: { createdAt: "asc" },
    });
    return {
      items: rows.map((row) => this.presentProvider(row)),
    };
  }

  async createProvider(
    actor: AuthUser,
    input: { name: string; base_url: string; api_key?: string; enabled?: boolean },
    ip?: string,
  ) {
    if (!this.env.appMasterKey) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "master_key_missing", "未配置 APP_MASTER_KEY，无法保存密钥");
    }
    const row = await this.prisma.llmProvider.create({
      data: {
        brandId: actor.brandId,
        name: input.name.trim(),
        baseUrl: normalizeBaseUrl(input.base_url),
        apiKeyCiphertext: input.api_key?.trim() ? sealSecret(input.api_key.trim(), this.env.appMasterKey) : null,
        enabled: input.enabled ?? true,
      },
    });
    await this.audit(actor, "llm.provider.create", row.id, { name: row.name }, ip);
    return this.presentProvider(row);
  }

  async patchProvider(
    actor: AuthUser,
    id: string,
    input: { name?: string; base_url?: string; api_key?: string; enabled?: boolean },
    ip?: string,
  ) {
    const existing = await this.requireProvider(actor.brandId, id);
    if (input.api_key !== undefined && !this.env.appMasterKey) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "master_key_missing", "未配置 APP_MASTER_KEY，无法保存密钥");
    }
    const row = await this.prisma.llmProvider.update({
      where: { id: existing.id },
      data: {
        name: input.name?.trim() ?? undefined,
        baseUrl: input.base_url !== undefined ? normalizeBaseUrl(input.base_url) : undefined,
        apiKeyCiphertext:
          input.api_key === undefined
            ? undefined
            : input.api_key.trim()
              ? sealSecret(input.api_key.trim(), this.env.appMasterKey!)
              : null,
        enabled: input.enabled,
      },
    });
    await this.audit(actor, "llm.provider.update", row.id, { name: row.name, rotated_key: input.api_key !== undefined }, ip);
    return this.presentProvider(row);
  }

  async listModels(actor: AuthUser, purpose?: string) {
    await this.materializeEnvEndpoints(actor.brandId);
    const rows = await this.prisma.llmModel.findMany({
      where: {
        brandId: actor.brandId,
        ...(purpose ? { purpose } : {}),
      },
      include: { provider: { select: { id: true, name: true, enabled: true } } },
      orderBy: [{ purpose: "asc" }, { createdAt: "asc" }],
    });
    return { items: rows.map((row) => this.presentModel(row)) };
  }

  async createModel(
    actor: AuthUser,
    input: {
      provider_id: string;
      model_name: string;
      purpose: LlmPurpose;
      input_price?: number | null;
      output_price?: number | null;
      timeout_ms?: number;
      dimensions?: number | null;
      enabled?: boolean;
      is_default?: boolean;
    },
    ip?: string,
  ) {
    await this.requireProvider(actor.brandId, input.provider_id);
    // 未显式指定时：仅当该用途还没有默认模型才自动设默认，避免新建盖掉原默认（含环境变量落库的 Agnes）。
    const existingDefault = await this.prisma.llmModel.findFirst({
      where: { brandId: actor.brandId, purpose: input.purpose, isDefault: true },
      select: { id: true },
    });
    const makeDefault = input.is_default === true || (input.is_default === undefined && !existingDefault);
    const row = await this.prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.llmModel.updateMany({
          where: { brandId: actor.brandId, purpose: input.purpose, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.llmModel.create({
        data: {
          brandId: actor.brandId,
          providerId: input.provider_id,
          modelName: input.model_name.trim(),
          purpose: input.purpose,
          inputPrice: input.input_price ?? null,
          outputPrice: input.output_price ?? null,
          timeoutMs: input.timeout_ms ?? 12_000,
          dimensions: input.purpose === "embedding" ? (input.dimensions ?? this.env.embeddingDimensions) : null,
          enabled: input.enabled ?? true,
          isDefault: makeDefault,
        },
        include: { provider: { select: { id: true, name: true, enabled: true } } },
      });
    });
    await this.audit(actor, "llm.model.create", row.id, { purpose: row.purpose, model: row.modelName, is_default: makeDefault }, ip);
    return this.presentModel(row);
  }

  async patchModel(
    actor: AuthUser,
    id: string,
    input: {
      model_name?: string;
      input_price?: number | null;
      output_price?: number | null;
      timeout_ms?: number;
      dimensions?: number | null;
      enabled?: boolean;
    },
    ip?: string,
  ) {
    const existing = await this.requireModel(actor.brandId, id);
    const row = await this.prisma.llmModel.update({
      where: { id: existing.id },
      data: {
        modelName: input.model_name?.trim(),
        inputPrice: input.input_price === undefined ? undefined : input.input_price,
        outputPrice: input.output_price === undefined ? undefined : input.output_price,
        timeoutMs: input.timeout_ms,
        dimensions: input.dimensions === undefined ? undefined : input.dimensions,
        enabled: input.enabled,
      },
      include: { provider: { select: { id: true, name: true, enabled: true } } },
    });
    await this.audit(actor, "llm.model.update", row.id, { purpose: row.purpose, model: row.modelName }, ip);
    return this.presentModel(row);
  }

  async setDefault(actor: AuthUser, id: string, ip?: string) {
    const existing = await this.requireModel(actor.brandId, id);
    if (!existing.enabled) {
      throw new ApiException(HttpStatus.CONFLICT, "model_disabled", "停用的模型不能设为默认");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.llmModel.updateMany({
        where: { brandId: actor.brandId, purpose: existing.purpose, isDefault: true },
        data: { isDefault: false },
      });
      await tx.llmModel.update({ where: { id: existing.id }, data: { isDefault: true } });
    });
    await this.audit(actor, "llm.model.set_default", existing.id, { purpose: existing.purpose }, ip);
    const row = await this.prisma.llmModel.findUniqueOrThrow({
      where: { id: existing.id },
      include: { provider: { select: { id: true, name: true, enabled: true } } },
    });
    return this.presentModel(row);
  }

  /** 对已保存模型发一次最小请求，验证地址/密钥/模型名是否可用。 */
  async testModel(actor: AuthUser, id: string, ip?: string): Promise<LlmProbeResult> {
    const row = await this.prisma.llmModel.findFirst({
      where: { id, brandId: actor.brandId },
      include: { provider: true },
    });
    if (!row?.provider) throw new ApiException(HttpStatus.NOT_FOUND, "model_not_found", "模型不存在");
    if (!row.provider.apiKeyCiphertext || !this.env.appMasterKey) {
      throw new ApiException(HttpStatus.CONFLICT, "provider_key_missing", "供应商还没有可用密钥");
    }
    let apiKey: string;
    try {
      apiKey = openSecret(row.provider.apiKeyCiphertext, this.env.appMasterKey);
    } catch {
      throw new ApiException(HttpStatus.CONFLICT, "provider_key_invalid", "供应商密钥无法解密，请重新填写");
    }
    const result = await this.probeEndpoint({
      purpose: row.purpose,
      source: "database",
      baseUrl: row.provider.baseUrl,
      model: row.modelName,
      apiKey,
      timeoutMs: Math.min(row.timeoutMs, 20_000),
      dimensions: row.dimensions ?? this.env.embeddingDimensions,
    });
    await this.audit(
      actor,
      "llm.model.test",
      row.id,
      { purpose: row.purpose, model: row.modelName, ok: result.ok, latency_ms: result.latency_ms },
      ip,
    );
    return result;
  }

  /** 测当前生效的聊天或嵌入配置（库内默认，否则环境变量）。 */
  async testEffective(actor: AuthUser, purpose: "generator" | "embedding", ip?: string): Promise<LlmProbeResult> {
    const endpoint = await this.resolve(actor.brandId, purpose);
    if (!endpoint.configured || !endpoint.apiKey || !endpoint.baseUrl || !endpoint.model) {
      throw new ApiException(HttpStatus.CONFLICT, "endpoint_unconfigured", purpose === "generator" ? "聊天模型尚未配置" : "嵌入模型尚未配置");
    }
    const result = await this.probeEndpoint({
      purpose,
      source: endpoint.source,
      baseUrl: endpoint.baseUrl,
      model: endpoint.model,
      apiKey: endpoint.apiKey,
      timeoutMs: Math.min(endpoint.timeoutMs, 20_000),
      dimensions: endpoint.dimensions,
    });
    await this.audit(
      actor,
      "llm.effective.test",
      endpoint.modelId ?? actor.brandId,
      { purpose, model: endpoint.model, source: endpoint.source, ok: result.ok, latency_ms: result.latency_ms },
      ip,
    );
    return result;
  }

  /**
   * 运行时解析：库内默认模型优先，否则回退环境变量。
   * planner / vision / summary 若未单独配置，回退到 generator（含 env）。
   */
  async resolve(
    brandId: string,
    purpose: "generator" | "embedding" | "planner" | "vision" | "summary",
  ): Promise<ResolvedLlmEndpoint> {
    const fromDb = await this.resolveFromDatabase(brandId, purpose);
    if (fromDb) return fromDb;
    if (purpose === "planner" || purpose === "vision" || purpose === "summary") {
      const generatorDb = await this.resolveFromDatabase(brandId, "generator");
      if (generatorDb) return generatorDb;
      return this.envFallback("generator");
    }
    return this.envFallback(purpose);
  }

  private async resolveFromDatabase(
    brandId: string,
    purpose: "generator" | "embedding" | "planner" | "vision" | "summary",
  ): Promise<ResolvedLlmEndpoint | null> {
    const row = await this.prisma.llmModel.findFirst({
      where: {
        brandId,
        purpose,
        enabled: true,
        isDefault: true,
        provider: { enabled: true },
      },
      include: { provider: true },
    });
    if (!row?.provider) return null;
    let apiKey: string | null = null;
    if (row.provider.apiKeyCiphertext && this.env.appMasterKey) {
      try {
        apiKey = openSecret(row.provider.apiKeyCiphertext, this.env.appMasterKey);
      } catch {
        apiKey = null;
      }
    }
    return {
      configured: Boolean(apiKey && row.provider.baseUrl && row.modelName),
      source: "database",
      baseUrl: row.provider.baseUrl,
      model: row.modelName,
      apiKey,
      apiKeyMasked: maskSecret(apiKey),
      timeoutMs: row.timeoutMs,
      dimensions: row.dimensions ?? this.env.embeddingDimensions,
      modelId: row.id,
      providerId: row.providerId,
    };
  }

  async status(actor: AuthUser) {
    await this.materializeEnvEndpoints(actor.brandId);
    const [chat, embedding, autoSend] = await Promise.all([
      this.resolve(actor.brandId, "generator"),
      this.resolve(actor.brandId, "embedding"),
      this.replyPolicy.isAutoSendEnabled(actor.brandId),
    ]);
    return {
      chat: {
        configured: chat.configured,
        source: chat.source,
        base_url: chat.baseUrl,
        model: chat.model,
        api_key_masked: chat.apiKeyMasked,
        timeout_ms: chat.timeoutMs,
      },
      embedding: {
        configured: embedding.configured,
        source: embedding.source,
        base_url: embedding.baseUrl,
        model: embedding.model,
        dimensions: embedding.dimensions,
        api_key_masked: embedding.apiKeyMasked,
        timeout_ms: embedding.timeoutMs,
      },
      auto_send_enabled: autoSend,
    };
  }

  private async probeEndpoint(input: {
    purpose: string;
    source: "database" | "env";
    baseUrl: string;
    model: string;
    apiKey: string;
    timeoutMs: number;
    dimensions: number;
  }): Promise<LlmProbeResult> {
    const started = Date.now();
    const base = {
      purpose: input.purpose,
      model: input.model,
      base_url: input.baseUrl,
      source: input.source,
    };
    if (input.purpose === "rerank") {
      return {
        ...base,
        ok: false,
        latency_ms: 0,
        detail: "当前还不支持测试 rerank",
      };
    }
    try {
      if (input.purpose === "embedding") {
        const vectors = await embedTexts({
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          model: input.model,
          texts: ["连通测试"],
          dimensions: input.dimensions,
          timeoutMs: input.timeoutMs,
        });
        const dims = vectors[0]?.length ?? 0;
        return {
          ...base,
          ok: true,
          latency_ms: Date.now() - started,
          detail: `嵌入成功，维度 ${dims}`,
        };
      }
      const generated = await chatCompletion({
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        model: input.model,
        messages: [
          { role: "system", content: "只回复两个字：通了" },
          { role: "user", content: "连通测试" },
        ],
        maxTokens: 16,
        temperature: 0,
        timeoutMs: input.timeoutMs,
      });
      return {
        ...base,
        ok: true,
        latency_ms: Date.now() - started,
        detail: `聊天成功，返回「${clip(generated.text, 40)}」`,
      };
    } catch (error) {
      return {
        ...base,
        ok: false,
        latency_ms: Date.now() - started,
        detail: sanitizeProbeError(error, input.apiKey),
      };
    }
  }

  /**
   * 把环境变量里的聊天/嵌入配置落成库内供应商与模型，避免「当前生效」一直只靠 env、
   * 新建其他默认模型后 Agnes 等记录从列表里消失、也无法切回。
   * 已有同基址供应商则复用；仅在该用途尚无默认时把落库模型标为默认。
   */
  private async materializeEnvEndpoints(brandId: string): Promise<void> {
    if (!this.env.appMasterKey) return;
    await this.materializeEnvPurpose(brandId, {
      purpose: "generator",
      name: "Agnes",
      baseUrl: normalizeBaseUrl(this.env.llmBaseUrl ?? "https://api.agnes-ai.cn/v1"),
      modelName: this.env.llmModel ?? "agnes-3.0-flash",
      apiKey: this.env.llmApiKey,
      dimensions: null,
    });
    const embeddingBase = normalizeBaseUrl(
      this.env.embeddingBaseUrl ?? "https://dashscope.aliyuncs.com/compatible-mode/v1",
    );
    await this.materializeEnvPurpose(brandId, {
      purpose: "embedding",
      name: embeddingBase.includes("dashscope") ? "通义嵌入" : "嵌入（环境变量）",
      baseUrl: embeddingBase,
      modelName: this.env.embeddingModel ?? "text-embedding-v3",
      apiKey: this.env.embeddingApiKey,
      dimensions: this.env.embeddingDimensions,
    });
  }

  private async materializeEnvPurpose(
    brandId: string,
    input: {
      purpose: "generator" | "embedding";
      name: string;
      baseUrl: string;
      modelName: string;
      apiKey: string | undefined;
      dimensions: number | null;
    },
  ): Promise<void> {
    if (!input.apiKey?.trim() || !this.env.appMasterKey) return;

    let provider = await this.prisma.llmProvider.findFirst({
      where: { brandId, baseUrl: input.baseUrl },
    });
    if (!provider) {
      provider = await this.prisma.llmProvider.create({
        data: {
          brandId,
          name: input.name,
          baseUrl: input.baseUrl,
          apiKeyCiphertext: sealSecret(input.apiKey.trim(), this.env.appMasterKey),
          enabled: true,
        },
      });
    } else if (!provider.apiKeyCiphertext) {
      provider = await this.prisma.llmProvider.update({
        where: { id: provider.id },
        data: { apiKeyCiphertext: sealSecret(input.apiKey.trim(), this.env.appMasterKey) },
      });
    }

    const existingModel = await this.prisma.llmModel.findFirst({
      where: {
        brandId,
        providerId: provider.id,
        purpose: input.purpose,
        modelName: input.modelName,
      },
    });
    if (existingModel) return;

    const hasDefault = await this.prisma.llmModel.findFirst({
      where: { brandId, purpose: input.purpose, isDefault: true },
      select: { id: true },
    });
    await this.prisma.llmModel.create({
      data: {
        brandId,
        providerId: provider.id,
        modelName: input.modelName,
        purpose: input.purpose,
        timeoutMs: 12_000,
        dimensions: input.purpose === "embedding" ? (input.dimensions ?? this.env.embeddingDimensions) : null,
        enabled: true,
        isDefault: !hasDefault,
      },
    });
  }

  private envFallback(purpose: "generator" | "embedding"): ResolvedLlmEndpoint {
    if (purpose === "generator") {
      const apiKey = this.env.llmApiKey ?? null;
      return {
        configured: Boolean(apiKey),
        source: "env",
        baseUrl: this.env.llmBaseUrl ?? "https://api.agnes-ai.cn/v1",
        model: this.env.llmModel ?? "agnes-3.0-flash",
        apiKey,
        apiKeyMasked: maskSecret(apiKey),
        timeoutMs: 12_000,
        dimensions: this.env.embeddingDimensions,
        modelId: null,
        providerId: null,
      };
    }
    const apiKey = this.env.embeddingApiKey ?? null;
    return {
      configured: Boolean(apiKey),
      source: "env",
      baseUrl: this.env.embeddingBaseUrl ?? "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: this.env.embeddingModel ?? "text-embedding-v3",
      apiKey,
      apiKeyMasked: maskSecret(apiKey),
      timeoutMs: 12_000,
      dimensions: this.env.embeddingDimensions,
      modelId: null,
      providerId: null,
    };
  }

  private presentProvider(row: {
    id: string;
    name: string;
    baseUrl: string;
    apiKeyCiphertext: string | null;
    enabled: boolean;
    updatedAt: Date;
  }) {
    let masked: string | null = null;
    if (row.apiKeyCiphertext && this.env.appMasterKey) {
      try {
        masked = maskSecret(openSecret(row.apiKeyCiphertext, this.env.appMasterKey));
      } catch {
        masked = "****";
      }
    }
    return {
      id: row.id,
      name: row.name,
      base_url: row.baseUrl,
      api_key_masked: masked,
      has_api_key: Boolean(row.apiKeyCiphertext),
      enabled: row.enabled,
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private presentModel(row: {
    id: string;
    providerId: string;
    modelName: string;
    purpose: string;
    inputPrice: { toString(): string } | null;
    outputPrice: { toString(): string } | null;
    timeoutMs: number;
    dimensions: number | null;
    enabled: boolean;
    isDefault: boolean;
    updatedAt: Date;
    provider: { id: string; name: string; enabled: boolean };
  }) {
    return {
      id: row.id,
      provider_id: row.providerId,
      provider_name: row.provider.name,
      provider_enabled: row.provider.enabled,
      model_name: row.modelName,
      purpose: row.purpose,
      input_price: row.inputPrice === null ? null : Number(row.inputPrice.toString()),
      output_price: row.outputPrice === null ? null : Number(row.outputPrice.toString()),
      timeout_ms: row.timeoutMs,
      dimensions: row.dimensions,
      enabled: row.enabled,
      is_default: row.isDefault,
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private async requireProvider(brandId: string, id: string) {
    const row = await this.prisma.llmProvider.findFirst({ where: { id, brandId } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "provider_not_found", "供应商不存在");
    return row;
  }

  private async requireModel(brandId: string, id: string) {
    const row = await this.prisma.llmModel.findFirst({ where: { id, brandId } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "model_not_found", "模型不存在");
    return row;
  }

  private async audit(actor: AuthUser, action: string, objectId: string, summary: object, ip?: string) {
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: action.startsWith("llm.provider") ? "llm_provider" : "llm_model",
        objectId,
        summary,
        ip: ip ?? null,
      },
    });
  }
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function clip(value: string, max: number): string {
  const text = value.trim().replace(/\s+/g, " ");
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function sanitizeProbeError(error: unknown, apiKey: string): string {
  let message = error instanceof Error ? error.message : "连通失败";
  if (error instanceof Error && error.name === "AbortError") message = "请求超时";
  if (apiKey && message.includes(apiKey)) message = message.split(apiKey).join("****");
  return clip(message, 180);
}
