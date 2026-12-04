import { Body, Controller, Get, Inject, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { HandoverWordService } from "./handover-word.service";

const draftSchema = z.object({ words: z.array(z.string().max(20)).max(80) }).strict();

@Controller()
export class HandoverWordController {
  constructor(@Inject(HandoverWordService) private readonly words: HandoverWordService) {}

  @Get("settings/handover-words")
  @RequirePermissions("config.read")
  get(@Req() request: Request) {
    return this.words.get(request.user!);
  }

  /** 保存草稿。这里不改已发布词表。 */
  @Put("settings/handover-words")
  @RequirePermissions("config.write")
  save(@Body() body: unknown, @Req() request: Request) {
    return this.words.saveDraft(request.user!, draftSchema.parse(body).words, request.ip);
  }

  /** 固定例句通过后，草稿才替换已发布版本。 */
  @Post("settings/handover-words/publish")
  @RequirePermissions("rule.publish")
  publish(@Req() request: Request) {
    return this.words.publish(request.user!, request.ip);
  }
}
