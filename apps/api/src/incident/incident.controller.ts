import { Body, Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { IncidentService } from "./incident.service";

const noteSchema = z.object({ note: z.string().max(200) }).strict();

@Controller()
export class IncidentController {
  constructor(@Inject(IncidentService) private readonly incidents: IncidentService) {}

  @Get("incidents")
  @RequirePermissions("incident.read")
  list(@Req() request: Request) {
    return this.incidents.list(request.user!);
  }

  @Get("incidents/:id")
  @RequirePermissions("incident.read")
  detail(@Param("id") id: string, @Req() request: Request) {
    return this.incidents.detail(request.user!, id);
  }

  /** 人工关闭。原因至少两个字。 */
  @Post("incidents/:id/resolve")
  @RequirePermissions("incident.write")
  resolve(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.incidents.resolve(request.user!, id, noteSchema.parse(body).note);
  }
}
