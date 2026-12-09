import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { Public, RequirePermissions } from "./guards";
import { AuthService } from "./auth.service";
import { assertRoleCodes, UserService } from "./user.service";
import { WsTicketService } from "./ws-ticket.service";

const loginSchema = z.object({
  tenant_code: z.string().trim().min(1).optional(),
  email: z.string().email("邮箱格式不正确"),
  password: z.string().min(1, "请填写密码"),
}).strict();

const refreshSchema = z.object({ refresh_token: z.string().min(1) }).strict();

const createUserSchema = z.object({
  name: z.string().trim().min(1).max(40),
  email: z.string().email(),
  role_codes: z.array(z.string()).min(1),
}).strict();

const updateUserSchema = z.object({
  status: z.enum(["active", "disabled"]).optional(),
  role_codes: z.array(z.string()).min(1).optional(),
}).strict();

@Controller()
export class IdentityController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(UserService) private readonly users: UserService,
    @Inject(WsTicketService) private readonly wsTickets: WsTicketService,
  ) {}

  @Public()
  @Post("auth/login")
  login(@Body() body: unknown, @Req() request: Request) {
    const input = loginSchema.parse(body);
    return this.auth.login(input.email, input.password, request.ip, input.tenant_code);
  }

  @Public()
  @Post("auth/refresh")
  refresh(@Body() body: unknown) {
    return this.auth.refresh(refreshSchema.parse(body).refresh_token);
  }

  @Post("auth/logout")
  logout(@Body() body: unknown) {
    return this.auth.logout(refreshSchema.parse(body).refresh_token);
  }

  @Get("me")
  me(@Req() request: Request) {
    return this.auth.me(request.user!.id);
  }

  @Get("users")
  @RequirePermissions("user.read")
  listUsers(@Req() request: Request, @Query("status") status?: string) {
    return this.users.list(request.user!, status);
  }

  @Post("users")
  @RequirePermissions("user.write")
  createUser(@Body() body: unknown, @Req() request: Request) {
    const input = createUserSchema.parse(body);
    assertRoleCodes(input.role_codes);
    return this.users.create(request.user!, { ...input, role_codes: input.role_codes }, request.ip);
  }

  @Patch("users/:id")
  @RequirePermissions("user.write")
  updateUser(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const input = updateUserSchema.parse(body);
    if (input.role_codes) assertRoleCodes(input.role_codes);
    return this.users.update(request.user!, id, { status: input.status, role_codes: input.role_codes }, request.ip);
  }

  @Post("users/:id/reset-password")
  @RequirePermissions("user.write")
  resetPassword(@Param("id") id: string, @Req() request: Request) {
    return this.users.resetPassword(request.user!, id, request.ip);
  }

  @Get("roles")
  @RequirePermissions("user.read")
  roles(@Req() request: Request) {
    return this.users.listRoles(request.user!);
  }

  /** 工作台 WebSocket 一次性票据。30 秒有效，用过即废。 */
  @Post("auth/ws-ticket")
  wsTicket(@Req() request: Request) {
    return this.wsTickets.issue(request.user!);
  }
}
