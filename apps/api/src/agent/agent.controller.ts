import { Body, Controller, Get, Inject, Param, Patch, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { AgentService } from "./agent.service";

const patchSchema = z.object({ max_concurrent: z.number().int() }).strict();

@Controller()
export class AgentController {
  constructor(@Inject(AgentService) private readonly agents: AgentService) {}

  @Get("agents")
  @RequirePermissions("agent.read")
  list(@Req() request: Request) {
    return this.agents.list(request.user!);
  }

  @Patch("agents/:userId")
  @RequirePermissions("agent.write")
  patch(@Param("userId") userId: string, @Body() body: unknown, @Req() request: Request) {
    return this.agents.patch(request.user!, userId, patchSchema.parse(body).max_concurrent);
  }
}
