import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { LlmConfigService } from "./llm-config.service";

/** 生效中的聊天/嵌入配置。库内默认优先，否则回退环境变量；密钥只打码。 */
@Controller()
export class LlmStatusController {
  constructor(@Inject(LlmConfigService) private readonly llm: LlmConfigService) {}

  @Get("llm/status")
  @RequirePermissions("ai.config")
  status(@Req() request: Request) {
    return this.llm.status(request.user!);
  }
}
