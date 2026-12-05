import { Body, Controller, Get, Inject, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { ReplyPolicyService } from "./reply-policy.service";

const saveSchema = z.object({
  audience: z.enum(["all", "whitelist"]),
  names: z.array(z.string()).max(200),
  auto_send_enabled: z.boolean().default(false),
}).strict();

@Controller()
export class ReplyPolicyController {
  constructor(@Inject(ReplyPolicyService) private readonly policy: ReplyPolicyService) {}

  @Get("settings/ai-reply")
  @RequirePermissions("config.read")
  get(@Req() request: Request) {
    return this.policy.get(request.user!);
  }

  @Put("settings/ai-reply")
  @RequirePermissions("config.write")
  save(@Body() body: unknown, @Req() request: Request) {
    return this.policy.save(request.user!, saveSchema.parse(body), request.ip);
  }
}
