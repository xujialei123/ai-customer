import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { ZodError } from "zod";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly log = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const traceId = request.traceId ?? "";
    const resolved = resolve(exception);
    if (resolved.status >= 500) {
      this.log.error(exception instanceof Error ? exception : resolved.message, exception instanceof Error ? exception.stack : undefined);
    }
    response.status(resolved.status).json({
      data: null,
      error: { code: resolved.code, message: resolved.message },
      trace_id: traceId,
    });
  }
}

function resolve(exception: unknown): { status: number; code: string; message: string } {
  if (exception instanceof ZodError) {
    const issue = exception.issues[0];
    const message = issue?.code === "unrecognized_keys" ? "请求里有不允许的字段" : issue?.message ?? "参数不正确";
    return { status: HttpStatus.BAD_REQUEST, code: "validation_failed", message };
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === "P2002") {
    return { status: HttpStatus.CONFLICT, code: "conflict", message: "记录已存在" };
  }
  if (exception instanceof HttpException) {
    const body = exception.getResponse();
    if (typeof body === "object" && body && "code" in body && "message" in body) {
      const record = body as { code: string; message: string };
      return { status: exception.getStatus(), code: record.code, message: record.message };
    }
    return { status: exception.getStatus(), code: "http_error", message: exception.message };
  }
  return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: "internal_error", message: "服务暂时不可用" };
}
