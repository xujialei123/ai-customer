import { randomUUID } from "node:crypto";
import { Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

export const TRACE_HEADER = "x-request-id";

@Injectable()
export class TraceMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const incoming = request.header(TRACE_HEADER);
    const traceId = incoming && /^[A-Za-z0-9-]{8,80}$/.test(incoming) ? incoming : randomUUID();
    request.traceId = traceId;
    response.setHeader(TRACE_HEADER, traceId);
    next();
  }
}
