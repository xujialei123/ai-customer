import { Body, Controller, Get, Inject, Param, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { ConfigService } from "./config.service";

const putSchema = z.object({ value: z.unknown() }).strict();

@Controller()
export class ConfigController {
  constructor(@Inject(ConfigService) private readonly configs: ConfigService) {}

  @Get("configs")
  @RequirePermissions("config.read")
  list(@Req() request: Request) {
    return this.configs.list(request.user!);
  }

  @Put("configs/:key")
  @RequirePermissions("config.write")
  put(@Param("key") key: string, @Body() body: unknown, @Req() request: Request) {
    return this.configs.put(request.user!, decodeURIComponent(key), putSchema.parse(body).value);
  }
}
