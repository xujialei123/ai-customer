import { Body, Controller, Get, Inject, Param, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { WecomSettingsService } from "../settings/wecom-settings.service";
import { NotifyService } from "./notify.service";

const saveWecomSchema = z
  .object({
    webhook_url: z.string().max(500).optional().nullable(),
    clear: z.boolean().optional(),
  })
  .strict();

const testWecomSchema = z
  .object({
    webhook_url: z.string().max(500).optional().nullable(),
  })
  .strict();

@Controller()
export class NotifyController {
  constructor(
    @Inject(NotifyService) private readonly notify: NotifyService,
    @Inject(WecomSettingsService) private readonly wecom: WecomSettingsService,
  ) {}

  @Get("notifications")
  @RequirePermissions("incident.read")
  list(@Req() request: Request) {
    return this.notify.list(request.user!);
  }

  @Post("notifications/:id/read")
  @RequirePermissions("incident.read")
  markRead(@Param("id") id: string, @Req() request: Request) {
    return this.notify.markRead(request.user!, id);
  }

  /** 配置页。没有完整 Webhook。与通知列表同权可读；改写仍要 config.write。 */
  @Get("settings/wecom")
  @RequirePermissions("incident.read")
  settings(@Req() request: Request) {
    return this.wecom.get(request.user!);
  }

  @Put("settings/wecom")
  @RequirePermissions("config.write")
  save(@Body() body: unknown, @Req() request: Request) {
    return this.wecom.save(request.user!, saveWecomSchema.parse(body), request.ip);
  }

  @Post("settings/wecom/test")
  @RequirePermissions("config.write")
  test(@Body() body: unknown, @Req() request: Request) {
    return this.wecom.test(request.user!, testWecomSchema.parse(body ?? {}));
  }
}
