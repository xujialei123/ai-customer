import { Body, Controller, Get, HttpStatus, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { ApiException } from "../common/api-exception";
import { RequirePermissions } from "../identity/guards";
import { ReportService } from "./report.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const exportSchema = z.object({ date: dateSchema, format: z.enum(["csv"]) }).strict();
const rebuildSchema = z.object({ date: dateSchema }).strict();

@Controller()
export class ReportController {
  constructor(@Inject(ReportService) private readonly reports: ReportService) {}

  /** 某一上海日历日的人数。未确认身份单独列出，没有满意度。 */
  @Get("reports/daily")
  @RequirePermissions("report.read")
  daily(@Query("date") date: string | undefined, @Req() request: Request) {
    const day = dateSchema.parse(date ?? shanghaiToday());
    return this.reports.daily(request.user!, day);
  }

  @Get("reports/today/live")
  @RequirePermissions("report.read")
  todayLive(@Req() request: Request) {
    return this.reports.todayLive(request.user!);
  }

  @Get("reports/agents")
  @RequirePermissions("report.read")
  agents(@Query("date") date: string | undefined, @Req() request: Request) {
    return this.reports.agentsReport(request.user!, dateSchema.parse(date ?? shanghaiToday()));
  }

  @Post("reports/exports")
  @RequirePermissions("report.export")
  createExport(@Body() body: unknown, @Req() request: Request) {
    const input = exportSchema.parse(body);
    return this.reports.createExport(request.user!, input.date, input.format);
  }

  @Get("reports/exports/:id")
  @RequirePermissions("report.export")
  async getExport(@Param("id") id: string, @Req() request: Request) {
    const row = await this.reports.getExport(request.user!, id);
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, "export_not_found", "导出任务不存在");
    const { content: _content, ...meta } = row;
    return meta;
  }

  @Get("reports/exports/:id/content")
  @RequirePermissions("report.export")
  async downloadExport(@Param("id") id: string, @Req() request: Request) {
    const row = await this.reports.getExport(request.user!, id);
    if (!row || !row.content) throw new ApiException(HttpStatus.NOT_FOUND, "export_not_found", "导出任务不存在或未完成");
    return { file_name: row.file_name, content: row.content };
  }

  @Post("reports/rebuilds")
  @RequirePermissions("report.rebuild")
  rebuild(@Body() body: unknown, @Req() request: Request) {
    return this.reports.rebuild(request.user!, rebuildSchema.parse(body).date);
  }

  /** 影子对照。只看会不会采用，不打开自动发送。 */
  @Get("reports/shadow")
  @RequirePermissions("report.read")
  shadow(@Req() request: Request) {
    return this.reports.shadow(request.user!);
  }
}

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
