import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { NotifyService } from "./notify.service";

@Controller()
export class NotifyController {
  constructor(@Inject(NotifyService) private readonly notify: NotifyService) {}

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

  /** 配置页。没有完整 Webhook。 */
  @Get("settings/wecom")
  @RequirePermissions("config.read")
  settings() {
    return this.notify.settings();
  }
}
