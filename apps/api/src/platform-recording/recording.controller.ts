import { Body, Controller, Get, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RECORDING_SLOT_KEYS } from "@aic/contracts";
import { Public, RequirePermissions } from "../identity/guards";
import { RecordingService } from "./recording.service";

const ensurePlatformSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(1).max(80),
  })
  .strict();

const startSchema = z
  .object({
    platform_id: z.string().uuid(),
    worker_id: z.string().uuid().optional(),
    url_patterns: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
    skip_optional: z.boolean().optional(),
  })
  .strict();

const captureSchema = z
  .object({
    slot_key: z.enum(RECORDING_SLOT_KEYS),
    css: z.string().trim().min(1).max(500),
    tag: z.string().trim().max(40).optional(),
    text_sample: z.string().trim().max(80).optional(),
    page_url: z.string().trim().max(500).optional(),
  })
  .strict();

const edgeCaptureSchema = captureSchema
  .extend({ session_id: z.string().uuid() })
  .strict();

const probeReportSchema = z
  .object({
    pack_id: z.string().uuid(),
    ok: z.boolean(),
    page_url: z.string().max(500).optional(),
    results: z
      .array(
        z
          .object({
            key: z.string(),
            css: z.string(),
            found: z.boolean(),
            count: z.number().int().optional(),
            error: z.string().max(200).optional(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

function bearer(authorization?: string): string {
  if (!authorization?.startsWith("Bearer ")) return "";
  return authorization.slice(7).trim();
}

@Controller()
export class RecordingController {
  constructor(@Inject(RecordingService) private readonly recording: RecordingService) {}

  @Get("recording/slots")
  @RequirePermissions("channel.write")
  slots() {
    return this.recording.slots();
  }

  @Get("recording/platforms")
  @RequirePermissions("channel.read")
  listPlatforms(@Req() request: Request) {
    return this.recording.listPlatforms(request.user!);
  }

  @Get("recording/sessions")
  @RequirePermissions("channel.write")
  listSessions(@Req() request: Request) {
    return this.recording.listSessions(request.user!);
  }

  @Get("recording/sessions/:id")
  @RequirePermissions("channel.write")
  getSession(@Param("id") id: string, @Req() request: Request) {
    return this.recording.getSession(request.user!, id);
  }

  @Get("recording/packs")
  @RequirePermissions("channel.read")
  listPacks(@Query("platform_id") platformId: string | undefined, @Req() request: Request) {
    return this.recording.listPacks(request.user!, platformId);
  }

  @Post("recording/platforms")
  @RequirePermissions("channel.write")
  ensurePlatform(@Body() body: unknown, @Req() request: Request) {
    return this.recording.ensurePlatform(request.user!, ensurePlatformSchema.parse(body), request.ip);
  }

  @Post("recording/sessions")
  @RequirePermissions("channel.write")
  start(@Body() body: unknown, @Req() request: Request) {
    return this.recording.startSession(request.user!, startSchema.parse(body), request.ip);
  }

  @Post("recording/sessions/:id/capture")
  @RequirePermissions("channel.write")
  captureAdmin(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.recording.captureFromAdmin(request.user!, id, captureSchema.parse(body), request.ip);
  }

  @Post("recording/sessions/:id/skip")
  @RequirePermissions("channel.write")
  skip(@Param("id") id: string, @Req() request: Request) {
    return this.recording.skipSlot(request.user!, id, request.ip);
  }

  @Post("recording/sessions/:id/cancel")
  @RequirePermissions("channel.write")
  cancel(@Param("id") id: string, @Req() request: Request) {
    return this.recording.cancelSession(request.user!, id, request.ip);
  }

  @Post("recording/sessions/:id/finish")
  @RequirePermissions("channel.write")
  finish(@Param("id") id: string, @Req() request: Request) {
    return this.recording.finishToDraft(request.user!, id, request.ip);
  }

  @Post("recording/packs/:id/probe")
  @RequirePermissions("channel.write")
  queueProbe(@Param("id") id: string, @Req() request: Request) {
    return this.recording.queueProbe(request.user!, id, request.ip);
  }

  @Post("recording/packs/:id/publish")
  @RequirePermissions("channel.write")
  publish(@Param("id") id: string, @Req() request: Request) {
    return this.recording.publishPack(request.user!, id, request.ip);
  }

  @Post("rpa/recording/capture")
  @Public()
  edgeCapture(@Body() body: unknown, @Req() request: Request) {
    return this.recording.captureFromEdge(bearer(request.headers.authorization), edgeCaptureSchema.parse(body));
  }

  @Post("rpa/recording/probe-report")
  @Public()
  edgeProbeReport(@Body() body: unknown, @Req() request: Request) {
    return this.recording.submitProbeReport(bearer(request.headers.authorization), probeReportSchema.parse(body));
  }
}
