import { Controller, Get, Inject, Param, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { AiRunService } from "./ai-run.service";

@Controller()
export class AiRunController {
  constructor(@Inject(AiRunService) private readonly runs: AiRunService) {}

  @Get("ai/runs")
  @RequirePermissions("ai.read")
  list(
    @Query("conversation_id") conversationId: string | undefined,
    @Query("status") status: string | undefined,
    @Query("limit") limit: string | undefined,
    @Req() request: Request,
  ) {
    const parsedLimit = limit ? z.coerce.number().int().min(1).max(100).parse(limit) : 50;
    return this.runs.list(request.user!, { conversationId, status, limit: parsedLimit });
  }

  @Get("ai/runs/:id")
  @RequirePermissions("ai.read")
  get(@Param("id") id: string, @Req() request: Request) {
    return this.runs.get(request.user!, id);
  }
}
