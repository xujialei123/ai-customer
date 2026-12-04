import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { MonitorService } from "./monitor.service";

@Controller()
export class MonitorController {
  constructor(@Inject(MonitorService) private readonly monitor: MonitorService) {}

  @Get("monitor/overview")
  @RequirePermissions("monitor.read")
  overview(@Req() request: Request) {
    return this.monitor.overview(request.user!);
  }
}
