import { Body, Controller, Get, Inject, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { RuleService } from "./rule.service";

@Controller()
export class RuleController {
  constructor(@Inject(RuleService) private readonly rules: RuleService) {}

  @Get("settings/rules")
  @RequirePermissions("rule.read")
  get(@Req() request: Request) {
    return this.rules.get(request.user!);
  }

  @Put("settings/rules")
  @RequirePermissions("rule.write")
  save(@Body() body: { document?: unknown }, @Req() request: Request) {
    return this.rules.saveDraft(request.user!, body.document, request.ip);
  }

  @Post("settings/rules/publish")
  @RequirePermissions("rule.publish")
  publish(@Req() request: Request) {
    return this.rules.publish(request.user!, request.ip);
  }
}
