import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { hash } from "bcryptjs";
import { randomBytes } from "node:crypto";
import { ROLE_CODES, type RoleCode } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

@Injectable()
export class UserService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, status?: string) {
    const users = await this.prisma.user.findMany({
      where: { brandId: actor.brandId, ...(status ? { status } : {}) },
      include: { roles: { include: { role: true } } },
      orderBy: { createdAt: "desc" },
    });
    return {
      items: users.map(toUser),
      next_cursor: null,
    };
  }

  async create(actor: AuthUser, input: { name: string; email: string; role_codes: RoleCode[] }, ip?: string) {
    const password = randomBytes(9).toString("base64url");
    const roles = await this.findRoles(actor.brandId, input.role_codes);
    const user = await this.prisma.user.create({
      data: {
        brandId: actor.brandId,
        name: input.name,
        email: input.email.toLowerCase(),
        passwordHash: await hash(password, 12),
        roles: { create: roles.map((role) => ({ roleId: role.id })) },
      },
      include: { roles: { include: { role: true } } },
    });
    await this.audit(actor, "user.create", user.id, { email: user.email, roles: input.role_codes }, ip);
    return { user: toUser(user), temporary_password: password };
  }

  async update(
    actor: AuthUser,
    userId: string,
    input: { status?: "active" | "disabled"; role_codes?: RoleCode[] },
    ip?: string,
  ) {
    if (userId === actor.id && input.status === "disabled") {
      throw new ApiException(HttpStatus.CONFLICT, "conflict", "不能停用自己");
    }
    const existing = await this.requireUser(actor.brandId, userId);
    if (input.role_codes) {
      const roles = await this.findRoles(actor.brandId, input.role_codes);
      await this.prisma.userRole.deleteMany({ where: { userId } });
      await this.prisma.userRole.createMany({ data: roles.map((role) => ({ userId, roleId: role.id })) });
    }
    const user = await this.prisma.user.update({
      where: { id: existing.id },
      data: { status: input.status },
      include: { roles: { include: { role: true } } },
    });
    await this.audit(actor, "user.update", user.id, { status: input.status ?? null, roles: input.role_codes ?? null }, ip);
    return toUser(user);
  }

  async resetPassword(actor: AuthUser, userId: string, ip?: string) {
    await this.requireUser(actor.brandId, userId);
    const password = randomBytes(9).toString("base64url");
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hash(password, 12), failedLoginCount: 0, lockedUntil: null },
    });
    await this.audit(actor, "user.reset_password", userId, { changed: true }, ip);
    return { temporary_password: password };
  }

  async listRoles(actor: AuthUser) {
    const roles = await this.prisma.role.findMany({
      where: { brandId: actor.brandId },
      include: { permissions: { include: { permission: true } } },
      orderBy: { code: "asc" },
    });
    return {
      items: roles.map((role) => ({
        code: role.code,
        name: role.name,
        permissions: role.permissions.map((item) => item.permission.code),
      })),
      next_cursor: null,
    };
  }

  private async findRoles(brandId: string, codes: RoleCode[]) {
    const unique = [...new Set(codes)];
    const roles = await this.prisma.role.findMany({ where: { brandId, code: { in: unique } } });
    if (roles.length !== unique.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "角色不存在");
    }
    return roles;
  }

  private async requireUser(brandId: string, userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, brandId } });
    if (!user) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "用户不存在");
    return user;
  }

  private audit(actor: AuthUser, action: string, objectId: string, summary: object, ip?: string) {
    return this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action,
        objectType: "user",
        objectId,
        summary,
        ip: ip ?? null,
      },
    });
  }
}

function toUser(user: {
  id: string;
  name: string;
  email: string;
  status: string;
  roles: { role: { code: string; name: string } }[];
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    status: user.status,
    roles: user.roles.map((link) => ({ code: link.role.code, name: link.role.name })),
  };
}

export function assertRoleCodes(codes: string[]): asserts codes is RoleCode[] {
  const allowed = new Set<string>(ROLE_CODES);
  if (codes.some((code) => !allowed.has(code))) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "不能分配未预置的角色");
  }
}
