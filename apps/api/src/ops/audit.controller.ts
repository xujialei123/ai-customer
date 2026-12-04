import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { RequirePermissions } from "../identity/guards";
import { AuditService } from "./audit.service";

@Controller()
export class AuditController {
  constructor(@Inject(AuditService) private readonly audits: AuditService) {}

  @Get("audit-logs")
  @RequirePermissions("audit.read")
  list(
    @Req() request: Request,
    @Query("action") action?: string,
    @Query("object_type") objectType?: string,
    @Query("actor_user_id") actorUserId?: string,
  ) {
    return this.audits.list(request.user!, {
      action,
      object_type: objectType,
      actor_user_id: actorUserId,
    });
  }
}
