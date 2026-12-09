import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import WebSocket from "ws";
import { loadDotEnv } from "../config/env";

loadDotEnv();

function subscribe(credential: { token: string } | { ticket: string }, conversationId: string): Promise<string> {
  const query = new URLSearchParams(credential);
  const socket = new WebSocket(`ws://127.0.0.1:3001/?${query}`, { handshakeTimeout: 5000 });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error("等待订阅结果超时"));
    }, 5000);
    socket.once("close", () => clearTimeout(timer));
    socket.once("error", reject);
    socket.on("message", (raw) => {
      const { type } = JSON.parse(String(raw));
      if (type === "ready") {
        socket.send(JSON.stringify({ type: "subscribe", conversation_id: conversationId }));
      } else if (type === "subscribed" || type === "subscription_denied") {
        socket.close();
        resolve(type);
      }
    });
  });
}

test("本地双租户登录、会话订阅、报表下载和知识草稿", async () => {
  const prisma = new PrismaClient();
  const nonce = randomUUID();
  const tenantCode = `test-${nonce}`;
  const email = `${nonce}@example.invalid`;
  const password = randomUUID();
  const origin = "http://127.0.0.1:3000/api/v1";
  const login = (tenant_code?: string) => fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, tenant_code }),
  });
  const me = (token: string) => fetch(`${origin}/me`, {
    headers: { authorization: `Bearer ${token}` },
  });

  try {
    const primary = await prisma.brand.findUniqueOrThrow({ where: { code: "default" } });
    const secondary = await prisma.brand.create({ data: { code: tenantCode, name: "租户登录测试" } });
    const platform = await prisma.platform.findUniqueOrThrow({ where: { code: "meituan" } });
    const account = await prisma.platformAccount.create({
      data: { brandId: secondary.id, platformId: platform.id, name: nonce, externalAccount: nonce },
    });
    const customer = await prisma.customer.create({
      data: { brandId: secondary.id, customerNo: nonce, displayName: "测试顾客" },
    });
    const identity = await prisma.customerPlatformIdentity.create({
      data: { customerId: customer.id, platformAccountId: account.id, platformCustomerKey: nonce,
        keySource: "test", confidence: 1, identityStatus: "confirmed" },
    });
    const conversation = await prisma.conversation.create({
      data: { brandId: secondary.id, platformAccountId: account.id, customerId: customer.id,
        identityId: identity.id, platformConversationKey: nonce, identityStatus: "confirmed" },
    });
    const passwordHash = await hash(password, 4);
    const permissions = await prisma.permission.findMany({
      where: { code: { in: ["conversation.read", "report.export", "knowledge.read", "knowledge.write"] } },
    });
    assert.equal(permissions.length, 4);
    const report = await prisma.reportExport.create({
      data: { brandId: secondary.id, statDate: new Date(), format: "csv", status: "completed",
        requestedBy: nonce, fileName: "tenant-test.csv", content: nonce },
    });
    let primaryToken = "";
    for (const brandId of [primary.id, secondary.id]) {
      const user = await prisma.user.create({ data: { brandId, email, passwordHash, name: "登录测试" } });
      const role = await prisma.role.create({
        data: { brandId, code: tenantCode, name: "登录测试",
          permissions: { create: permissions.map((permission) => ({ permissionId: permission.id })) } },
      });
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
      const response = await login(brandId === primary.id ? undefined : tenantCode);
      assert.equal(response.status, 201);
      const { data } = await response.json();
      if (brandId === primary.id) primaryToken = data.access_token;
      const profile = await me(data.access_token);
      assert.equal(profile.status, 200);
      assert.equal((await profile.json()).data.id, user.id);
      const ticketResponse = await fetch(`${origin}/auth/ws-ticket`, {
        method: "POST",
        headers: { authorization: `Bearer ${data.access_token}` },
      });
      assert.equal(ticketResponse.status, 201);
      const { ticket } = (await ticketResponse.json()).data;
      assert.equal(await subscribe({ ticket }, conversation.id),
        brandId === primary.id ? "subscription_denied" : "subscribed");
      const detail = await fetch(`${origin}/conversations/${conversation.id}`, {
        headers: { authorization: `Bearer ${data.access_token}` },
      });
      assert.equal(detail.status, brandId === primary.id ? 404 : 200);
      const download = await fetch(`${origin}/reports/exports/${report.id}/content`, {
        headers: { authorization: `Bearer ${data.access_token}` },
      });
      assert.equal(download.status, brandId === primary.id ? 404 : 200);
      if (brandId === secondary.id) assert.equal((await download.json()).data.content, nonce);
      if (brandId === secondary.id) {
        const draft = { title: nonce, body: "本地租户隔离测试草稿" };
        const documentsUrl = `${origin}/knowledge/documents`;
        const secondaryHeaders = { authorization: `Bearer ${data.access_token}`, "content-type": "application/json" };
        const created = await fetch(documentsUrl, {
          method: "POST", headers: secondaryHeaders, body: JSON.stringify(draft),
        });
        assert.equal(created.status, 201);
        const document = (await created.json()).data;
        const documentUrl = `${documentsUrl}/${document.id}`;
        const primaryHeaders = { authorization: `Bearer ${primaryToken}`, "content-type": "application/json" };
        assert.equal((await fetch(documentUrl, { headers: primaryHeaders })).status, 404);
        assert.equal((await fetch(documentUrl, {
          method: "PATCH", headers: primaryHeaders, body: JSON.stringify({ ...draft, body: "跨租户改写" }),
        })).status, 404);
        const detail = await fetch(documentUrl, { headers: secondaryHeaders });
        assert.equal(detail.status, 200);
        assert.equal((await detail.json()).data.body, draft.body);
        await prisma.userRole.deleteMany({ where: { userId: user.id } });
        assert.equal(await subscribe({ token: data.access_token }, conversation.id), "subscription_denied");
        await prisma.brand.update({ where: { id: secondary.id }, data: { status: "disabled" } });
        assert.equal((await login(tenantCode)).status, 401);
        assert.equal((await me(data.access_token)).status, 401);
        const refresh = await fetch(`${origin}/auth/refresh`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refresh_token: data.refresh_token }),
        });
        assert.equal(refresh.status, 401);
      }
    }
    assert.equal((await login(`missing-${nonce}`)).status, 401);
  } finally {
    try {
      await prisma.$transaction([
        prisma.auditLog.deleteMany({ where: { actor: { email } } }),
        prisma.knowledgeDocumentVersion.deleteMany({ where: { document: { title: nonce, author: { email } } } }),
        prisma.knowledgeDocument.deleteMany({ where: { title: nonce, author: { email } } }),
        prisma.refreshToken.deleteMany({ where: { user: { email } } }),
        prisma.userRole.deleteMany({ where: { user: { email }, role: { code: tenantCode } } }),
        prisma.rolePermission.deleteMany({ where: { role: { code: tenantCode } } }),
        prisma.role.deleteMany({ where: { code: tenantCode } }),
        prisma.reportExport.deleteMany({ where: { brand: { code: tenantCode }, requestedBy: nonce } }),
        prisma.user.deleteMany({ where: { email } }),
        prisma.conversation.deleteMany({ where: { brand: { code: tenantCode }, platformConversationKey: nonce } }),
        prisma.customerPlatformIdentity.deleteMany({ where: { account: { brand: { code: tenantCode } } } }),
        prisma.customer.deleteMany({ where: { brand: { code: tenantCode }, customerNo: nonce } }),
        prisma.platformAccount.deleteMany({ where: { brand: { code: tenantCode }, externalAccount: nonce } }),
        prisma.brand.deleteMany({ where: { code: tenantCode } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  }
});
