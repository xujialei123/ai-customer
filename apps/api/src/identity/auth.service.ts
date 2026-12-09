import { createHash, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { compare, hash } from "bcryptjs";
import { sign, verify } from "jsonwebtoken";
import type { PermissionCode } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import { AppEnv } from "../config/env";

const ACCESS_SECONDS = 60 * 60 * 2;
const REFRESH_SECONDS = 60 * 60 * 24 * 14;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppEnv) private readonly env: AppEnv,
  ) {}

  async login(email: string, password: string, ip: string | undefined, tenantCode = "default") {
    this.requireSecrets();
    const user = await this.prisma.user.findFirst({
      where: {
        email: email.toLowerCase(),
        brand: { code: tenantCode, status: "active" },
      },
    });
    if (!user) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_credentials", "邮箱或密码错误");
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "account_locked", "登录失败次数过多，请 15 分钟后再试");
    }
    const matched = await compare(password, user.passwordHash);
    if (!matched || user.status !== "active") {
      await this.recordFailure(user.id, user.failedLoginCount);
      throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_credentials", "邮箱或密码错误");
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit(user.brandId, user.id, "auth.login", "user", user.id, {}, ip);
    return this.issueTokens(user.id);
  }

  async refresh(refreshToken: string) {
    this.requireSecrets();
    const payload = this.readRefresh(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { id: payload.jti },
      include: { user: { include: { brand: true } } },
    });
    const hashValue = sha256(refreshToken);
    if (!stored || stored.userId !== payload.sub || stored.revokedAt ||
      stored.expiresAt.getTime() < Date.now() || stored.tokenHash !== hashValue ||
      stored.user.status !== "active" || stored.user.brand.status !== "active") {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "登录已失效");
    }
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    return this.issueTokens(stored.userId);
  }

  async logout(refreshToken: string) {
    const payload = this.readRefresh(refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { id: payload.jti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
    });
    if (!user) throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "请先登录");
    const permissions = new Set<PermissionCode>();
    const roles = user.roles.filter((link) => link.role.brandId === user.brandId).map((link) => {
      for (const item of link.role.permissions) permissions.add(item.permission.code as PermissionCode);
      return { code: link.role.code, name: link.role.name };
    });
    return { id: user.id, name: user.name, email: user.email, roles, permissions: [...permissions] };
  }

  private async issueTokens(userId: string) {
    const accessToken = sign({ sub: userId }, this.env.jwtSecret!, { expiresIn: ACCESS_SECONDS });
    const refreshId = randomUUID();
    const refreshToken = sign({ sub: userId, jti: refreshId }, this.env.jwtRefreshSecret!, { expiresIn: REFRESH_SECONDS });
    await this.prisma.refreshToken.create({
      data: {
        id: refreshId,
        userId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_SECONDS * 1000),
      },
    });
    return { access_token: accessToken, refresh_token: refreshToken, expires_in: ACCESS_SECONDS };
  }

  private readRefresh(token: string): { sub: string; jti: string } {
    if (!this.env.jwtRefreshSecret) this.requireSecrets();
    try {
      const payload = verify(token, this.env.jwtRefreshSecret!) as { sub?: string; jti?: string };
      if (!payload.sub || !payload.jti) throw new Error("missing");
      return { sub: payload.sub, jti: payload.jti };
    } catch {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "登录已失效");
    }
  }

  private async recordFailure(userId: string, previous: number): Promise<void> {
    const failedLoginCount = previous + 1;
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginCount,
        lockedUntil: failedLoginCount >= LOCK_AFTER ? new Date(Date.now() + LOCK_MS) : null,
      },
    });
  }

  private requireSecrets(): void {
    if (!this.env.jwtSecret || !this.env.jwtRefreshSecret || !this.env.databaseUrl) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "not_configured", "认证或数据库尚未配置");
    }
  }

  private audit(
    brandId: string,
    actorUserId: string,
    action: string,
    objectType: string,
    objectId: string,
    summary: object,
    ip: string | undefined,
  ) {
    return this.prisma.auditLog.create({
      data: { brandId, actorUserId, action, objectType, objectId, summary, ip: ip ?? null },
    });
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
