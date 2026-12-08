import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { ChannelService } from "./channel.service";

const createAccountSchema = z.object({
  platform_code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(1).max(80),
  external_account: z.string().trim().max(120).nullable().optional(),
}).strict();

const updateAccountSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
}).strict();

const reasonSchema = z.object({ reason: z.string().trim().min(2).max(200) }).strict();
const pauseSchema = z.object({ reason: z.string().trim().max(200).optional() }).strict();

const productSchema = z.object({
  platform_account_id: z.string().uuid(),
  external_product_id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  store_id: z.string().uuid().nullable().optional(),
}).strict();

@Controller()
export class ChannelController {
  constructor(@Inject(ChannelService) private readonly channel: ChannelService) {}

  @Get("platform-accounts")
  @RequirePermissions("channel.read")
  list(@Req() request: Request) {
    return this.channel.listAccounts(request.user!);
  }

  @Post("platform-accounts")
  @RequirePermissions("channel.write")
  create(@Body() body: unknown, @Req() request: Request) {
    return this.channel.createAccount(request.user!, createAccountSchema.parse(body), request.ip);
  }

  @Patch("platform-accounts/:id")
  @RequirePermissions("channel.write")
  update(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.channel.updateAccount(request.user!, id, updateAccountSchema.parse(body), request.ip);
  }

  @Post("platform-accounts/:id/pause")
  @RequirePermissions("channel.operate")
  pause(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.channel.pause(request.user!, id, pauseSchema.parse(body).reason, request.ip);
  }

  @Post("platform-accounts/:id/activate")
  @RequirePermissions("channel.operate")
  activate(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    const parsed = pauseSchema.parse(body ?? {});
    return this.channel.activate(request.user!, id, parsed.reason, request.ip);
  }

  @Post("platform-accounts/:id/resume")
  @RequirePermissions("rpa.account.recover")
  resume(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.channel.recover(request.user!, id, reasonSchema.parse(body).reason, request.ip);
  }

  @Get("platform-products")
  @RequirePermissions("product.read")
  products(@Req() request: Request, @Query("review_status") reviewStatus?: string) {
    return this.channel.listProducts(request.user!, reviewStatus);
  }

  @Post("platform-products")
  @RequirePermissions("product.write")
  createProduct(@Body() body: unknown, @Req() request: Request) {
    return this.channel.createProduct(request.user!, productSchema.parse(body), request.ip);
  }

  /** 整表的坏行要返回，所以一行失败不拒绝其余草稿。 */
  @Post("platform-products/import")
  @RequirePermissions("product.write")
  importProducts(@Body() body: unknown, @Req() request: Request) {
    const input = z.object({ csv: z.string().min(1).max(200_000) }).strict().parse(body);
    return this.channel.importProducts(request.user!, input.csv, request.ip);
  }

  @Post("platform-products/:id/approve")
  @RequirePermissions("product.approve")
  approve(@Param("id") id: string, @Req() request: Request) {
    return this.channel.approveProduct(request.user!, id, request.ip);
  }
}
