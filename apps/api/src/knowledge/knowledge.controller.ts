import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { KnowledgeService } from "./knowledge.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const draftSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    /** 可省略，后端默认「未分类」。 */
    category: z.string().trim().max(40).optional(),
    body: z.string().trim().min(1).max(200_000),
    source_filename: z.string().trim().max(200).optional(),
  })
  .strict();

@Controller()
export class KnowledgeController {
  constructor(@Inject(KnowledgeService) private readonly knowledge: KnowledgeService) {}

  @Get("knowledge/documents")
  @RequirePermissions("knowledge.read")
  list(@Req() request: Request) {
    return this.knowledge.list(request.user!);
  }

  @Get("knowledge/documents/:id")
  @RequirePermissions("knowledge.read")
  detail(@Param("id") id: string, @Req() request: Request) {
    return this.knowledge.getDocument(request.user!, id);
  }

  /** 上传只产生草稿。发布是单独的动作。 */
  @Post("knowledge/documents/import")
  @RequirePermissions("knowledge.write")
  importDocuments(@Body() body: unknown, @Req() request: Request) {
    const input = z.object({ csv: z.string().min(1).max(400_000) }).strict().parse(body);
    return this.knowledge.importDocuments(request.user!, input.csv, request.ip);
  }

  /** 单篇文本草稿。给 txt / markdown 本地上传用，不解析 PDF/Word/图片。 */
  @Post("knowledge/documents")
  @RequirePermissions("knowledge.write")
  createDocument(@Body() body: unknown, @Req() request: Request) {
    return this.knowledge.createDocument(request.user!, draftSchema.parse(body), request.ip);
  }

  @Patch("knowledge/documents/:id")
  @RequirePermissions("knowledge.write")
  updateDraft(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = draftSchema.omit({ source_filename: true }).parse(body);
    return this.knowledge.updateDraft(request.user!, id, input, request.ip);
  }

  /** 把草稿切成可检索片段。旧的已发布版本同时下线。可带有效期。 */
  @Post("knowledge/documents/:id/publish")
  @RequirePermissions("knowledge.publish")
  publish(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = z
      .object({
        valid_from: z.string().datetime().nullable().optional(),
        valid_to: z.string().datetime().nullable().optional(),
      })
      .strict()
      .optional()
      .parse(body ?? {});
    return this.knowledge.publish(request.user!, id, request.ip, input);
  }

  /** 已发布知识下线。片段立刻不可搜，并生成下一版草稿。 */
  @Post("knowledge/documents/:id/unpublish")
  @RequirePermissions("knowledge.publish")
  unpublish(@Param("id") id: string, @Req() request: Request) {
    return this.knowledge.unpublish(request.user!, id, request.ip);
  }

  /** 检索已发布正文。没有命中就返回空列表，不拿草稿凑。 */
  @Get("knowledge/search")
  @RequirePermissions("knowledge.read")
  search(@Query("q") q: string | undefined, @Req() request: Request) {
    return this.knowledge.search(request.user!, q ?? "");
  }

  /** 某一上海日历日的未命中问句聚类。 */
  @Get("knowledge/misses")
  @RequirePermissions("knowledge.read")
  misses(@Query("date") date: string | undefined, @Req() request: Request) {
    const day = dateSchema.parse(date ?? shanghaiToday());
    return this.knowledge.misses(request.user!, day);
  }

  /** 跑样例黄金题。不创建发送，也不据此打开自动发送。 */
  @Post("knowledge/golden/run")
  @RequirePermissions("knowledge.read")
  golden(@Req() request: Request) {
    return this.knowledge.runGolden(request.user!);
  }
}

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
