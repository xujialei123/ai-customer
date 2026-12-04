import { Body, Controller, Get, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { PROMPT_PURPOSES, PromptService } from "./prompt.service";

const draftSchema = z
  .object({
    purpose: z.enum(PROMPT_PURPOSES),
    body: z.string().trim().min(8).max(20_000),
  })
  .strict();

@Controller()
export class PromptController {
  constructor(@Inject(PromptService) private readonly prompts: PromptService) {}

  @Get("prompts")
  @RequirePermissions("prompt.read")
  list(@Query("purpose") purpose: string | undefined, @Req() request: Request) {
    return this.prompts.list(request.user!, purpose);
  }

  @Post("prompts")
  @RequirePermissions("prompt.write")
  create(@Body() body: unknown, @Req() request: Request) {
    return this.prompts.createDraft(request.user!, draftSchema.parse(body));
  }

  @Post("prompts/:id/publish")
  @RequirePermissions("prompt.publish")
  publish(@Param("id") id: string, @Req() request: Request) {
    return this.prompts.publish(request.user!, id);
  }
}
