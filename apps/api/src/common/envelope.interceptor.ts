import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import { map, Observable } from "rxjs";

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      map((data) => {
        // 文件下载原样返回，不要包进 JSON 信封。
        if (data instanceof StreamableFile) return data;
        return {
          data: data ?? null,
          error: null,
          trace_id: request.traceId ?? "",
        };
      }),
    );
  }
}
