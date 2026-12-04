import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { LLM_PURPOSES, LlmConfigService } from "./llm-config.service";

const providerCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    base_url: z.string().trim().url().max(500),
    api_key: z.string().trim().min(1).max(500).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

const providerPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    base_url: z.string().trim().url().max(500).optional(),
    api_key: z.string().trim().max(500).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

const modelCreateSchema = z
  .object({
    provider_id: z.string().uuid(),
    model_name: z.string().trim().min(1).max(120),
    purpose: z.enum(LLM_PURPOSES),
    input_price: z.number().nonnegative().nullable().optional(),
    output_price: z.number().nonnegative().nullable().optional(),
    timeout_ms: z.number().int().min(1000).max(120_000).optional(),
    dimensions: z.number().int().positive().max(8192).nullable().optional(),
    enabled: z.boolean().optional(),
    is_default: z.boolean().optional(),
  })
  .strict();

const modelPatchSchema = z
  .object({
    model_name: z.string().trim().min(1).max(120).optional(),
    input_price: z.number().nonnegative().nullable().optional(),
    output_price: z.number().nonnegative().nullable().optional(),
    timeout_ms: z.number().int().min(1000).max(120_000).optional(),
    dimensions: z.number().int().positive().max(8192).nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

@Controller()
export class LlmConfigController {
  constructor(@Inject(LlmConfigService) private readonly llm: LlmConfigService) {}

  @Get("llm/providers")
  @RequirePermissions("ai.config")
  listProviders(@Req() request: Request) {
    return this.llm.listProviders(request.user!);
  }

  @Post("llm/providers")
  @RequirePermissions("ai.config")
  createProvider(@Body() body: unknown, @Req() request: Request) {
    return this.llm.createProvider(request.user!, providerCreateSchema.parse(body), request.ip);
  }

  @Patch("llm/providers/:id")
  @RequirePermissions("ai.config")
  patchProvider(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.llm.patchProvider(request.user!, id, providerPatchSchema.parse(body), request.ip);
  }

  @Get("llm/models")
  @RequirePermissions("ai.config")
  listModels(@Query("purpose") purpose: string | undefined, @Req() request: Request) {
    return this.llm.listModels(request.user!, purpose);
  }

  @Post("llm/models")
  @RequirePermissions("ai.config")
  createModel(@Body() body: unknown, @Req() request: Request) {
    return this.llm.createModel(request.user!, modelCreateSchema.parse(body), request.ip);
  }

  @Patch("llm/models/:id")
  @RequirePermissions("ai.config")
  patchModel(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.llm.patchModel(request.user!, id, modelPatchSchema.parse(body), request.ip);
  }

  @Post("llm/models/:id/set-default")
  @RequirePermissions("ai.config")
  setDefault(@Param("id") id: string, @Req() request: Request) {
    return this.llm.setDefault(request.user!, id, request.ip);
  }

  @Post("llm/models/:id/test")
  @RequirePermissions("ai.config")
  testModel(@Param("id") id: string, @Req() request: Request) {
    return this.llm.testModel(request.user!, id, request.ip);
  }

  @Post("llm/test")
  @RequirePermissions("ai.config")
  testEffective(@Body() body: unknown, @Req() request: Request) {
    const purpose = z
      .object({ purpose: z.enum(["generator", "embedding"]) })
      .strict()
      .parse(body).purpose;
    return this.llm.testEffective(request.user!, purpose, request.ip);
  }
}
