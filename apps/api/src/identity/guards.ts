import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { PermissionCode } from "@aic/contracts";
import { verify } from "jsonwebtoken";
import type { Request } from "express";
import { ApiException } from "../common/api-exception";
import { AppEnv } from "../config/env";
import { PrismaService } from "../common/prisma.service";

export const IS_PUBLIC = "isPublic";
export const PERMISSIONS_KEY = "permissions";

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequirePermissions = (...codes: PermissionCode[]) => SetMetadata(PERMISSIONS_KEY, codes);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AppEnv) private readonly env: AppEnv,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.header("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token || !this.env.jwtSecret) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "请先登录");
    }

    let userId = "";
    try {
      const payload = verify(token, this.env.jwtSecret) as { sub?: string };
      userId = payload.sub ?? "";
    } catch {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "登录已失效");
    }

    // 权限以数据库为准。停用用户或刚收回的角色，不用等访问令牌过期。
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { brand: true, roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
    });
    if (!user || user.status !== "active" || user.brand.status !== "active") {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "账号不可用");
    }
    const permissions = new Set<PermissionCode>();
    for (const link of user.roles) {
      if (link.role.brandId !== user.brandId) continue;
      for (const item of link.role.permissions) {
        permissions.add(item.permission.code as PermissionCode);
      }
    }
    request.user = {
      id: user.id,
      brandId: user.brandId,
      name: user.name,
      email: user.email,
      permissions: [...permissions],
    };
    return true;
  }
}

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionCode[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const owned = new Set(request.user?.permissions ?? []);
    if (required.every((code) => owned.has(code))) return true;
    throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "没有权限");
  }
}
