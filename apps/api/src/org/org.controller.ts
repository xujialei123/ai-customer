import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermissions } from "../identity/guards";
import { OrgService, type StoreInput } from "./org.service";

const storeSchema = z.object({
  store_code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  address: z.string().trim().min(1).max(200),
  contact_name: z.string().trim().max(40).optional(),
  contact_phone: z.string().trim().max(20).optional(),
  region: z.string().trim().max(40).optional(),
  status: z.enum(["active", "paused", "closed"]).optional(),
  opened_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sales_staff_id: z.string().uuid().nullable().optional(),
  remark: z.string().max(500).optional(),
  saas_store_id: z.string().trim().max(64).nullable().optional(),
  pickup_notice: z.string().max(200).optional(),
}).strict();

const storePatchSchema = storeSchema.partial().strict();

const staffSchema = z.object({
  name: z.string().trim().min(1).max(40),
  phone: z.string().trim().max(20).optional(),
  remark: z.string().max(200).optional(),
  status: z.enum(["active", "left"]).optional(),
}).strict();

@Controller()
export class OrgController {
  constructor(@Inject(OrgService) private readonly org: OrgService) {}

  @Get("brand")
  brand(@Req() request: Request) {
    return this.org.brand(request.user!);
  }

  @Get("stores")
  @RequirePermissions("store.read")
  listStores(
    @Req() request: Request,
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("region") region?: string,
  ) {
    return this.org.listStores(request.user!, { q, status, region });
  }

  @Get("stores/:id")
  @RequirePermissions("store.read")
  getStore(@Param("id") id: string, @Req() request: Request) {
    return this.org.getStore(request.user!, id);
  }

  @Post("stores")
  @RequirePermissions("store.write")
  createStore(@Body() body: unknown, @Req() request: Request) {
    return this.org.createStore(request.user!, storeSchema.parse(body) as StoreInput, request.ip);
  }

  /** 整表里的坏行要返回给页面，所以这里不因为一行失败就拒绝整个请求。 */
  @Post("stores/import")
  @RequirePermissions("store.write")
  importStores(@Body() body: unknown, @Req() request: Request) {
    const input = z.object({ csv: z.string().min(1).max(200_000) }).strict().parse(body);
    return this.org.importStores(request.user!, input.csv, request.ip);
  }

  @Patch("stores/:id")
  @RequirePermissions("store.write")
  updateStore(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.org.updateStore(request.user!, id, storePatchSchema.parse(body) as Partial<StoreInput>, request.ip);
  }

  @Get("sales-staff")
  @RequirePermissions("store.read")
  listStaff(@Req() request: Request) {
    return this.org.listStaff(request.user!);
  }

  @Post("sales-staff")
  @RequirePermissions("store.write")
  createStaff(@Body() body: unknown, @Req() request: Request) {
    const input = staffSchema.parse(body);
    return this.org.createStaff(request.user!, input, request.ip);
  }

  @Patch("sales-staff/:id")
  @RequirePermissions("store.write")
  updateStaff(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.org.updateStaff(request.user!, id, staffSchema.partial().parse(body), request.ip);
  }
}
