import { Body, Controller, Get, Inject, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { PresenceService } from "./presence.service";

const presenceSchema = z.object({ presence: z.enum(["online", "busy", "offline"]) }).strict();

@Controller()
export class PresenceController {
  constructor(@Inject(PresenceService) private readonly presence: PresenceService) {}

  @Get("agent/presence")
  @RequirePermissions("conversation.reply")
  get(@Req() request: Request) {
    return this.presence.get(request.user!);
  }

  @Post("agent/presence")
  @RequirePermissions("conversation.reply")
  set(@Body() body: unknown, @Req() request: Request) {
    return this.presence.set(request.user!, presenceSchema.parse(body).presence);
  }
}
