/**
 * 工作台实时通道骨架。
 * 第一期只做鉴权后的心跳和会话订阅登记，消息仍以打开会话拉列表为准。
 * 断线后客户端应重新连并 subscribe。
 */
import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { verify } from "jsonwebtoken";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { AppEnv } from "../config/env";
import { PrismaService } from "../common/prisma.service";
import { WsTicketService } from "../identity/ws-ticket.service";

interface ClientState {
  socket: WebSocket;
  userId: string;
  brandId: string;
  conversations: Set<string>;
}

@Injectable()
export class WorkspaceGateway implements OnModuleDestroy {
  private readonly log = new Logger(WorkspaceGateway.name);
  private server: Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly clients = new Set<ClientState>();

  constructor(
    @Inject(AppEnv) private readonly env: AppEnv,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WsTicketService) private readonly wsTickets: WsTicketService,
  ) {}

  /** 挂在独立端口，避免和 Nest HTTP 升级冲突。默认 3001。 */
  start(port = Number(process.env.WS_PORT ?? 3001)) {
    this.server = createServer();
    this.wss = new WebSocketServer({ server: this.server });
    this.wss.on("connection", (socket, request) => {
      void this.accept(socket, request);
    });
    this.server.listen(port, () => this.log.log(`工作台 WebSocket 已监听 ${port}`));
  }

  /** 只推给订阅了这个会话的客户端。没有订阅者时静默。 */
  publishConversation(brandId: string, conversationId: string, payload: Record<string, unknown>) {
    const message = JSON.stringify({ type: "conversation.event", conversation_id: conversationId, ...payload });
    for (const client of this.clients) {
      if (client.brandId !== brandId) continue;
      if (!client.conversations.has(conversationId)) continue;
      if (client.socket.readyState === client.socket.OPEN) client.socket.send(message);
    }
  }

  async onModuleDestroy() {
    for (const client of this.clients) client.socket.close();
    this.clients.clear();
    await new Promise<void>((resolve) => this.wss?.close(() => resolve()));
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  private async accept(socket: WebSocket, request: IncomingMessage) {
    const url = new URL(request.url ?? "/", "http://localhost");
    const ticket = url.searchParams.get("ticket");
    let userId = "";
    let ticketBrandId: string | undefined;
    if (ticket) {
      const consumed = await this.wsTickets.consume(ticket);
      if (!consumed) {
        socket.close(4401, "票据无效或已过期");
        return;
      }
      userId = consumed.userId;
      ticketBrandId = consumed.brandId;
    } else {
      // 本地兼容：仍可用访问令牌。生产工作台应只走 ticket。
      const token = url.searchParams.get("token");
      if (!token || !this.env.jwtSecret) {
        socket.close(4401, "需要登录");
        return;
      }
      try {
        userId = (verify(token, this.env.jwtSecret) as { sub?: string }).sub ?? "";
      } catch {
        socket.close(4401, "登录已失效");
        return;
      }
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { brand: true } });
    if (!user || user.status !== "active" || user.brand.status !== "active" ||
      (ticketBrandId !== undefined && ticketBrandId !== user.brandId)) {
      socket.close(4401, "账号不可用");
      return;
    }
    const state: ClientState = { socket, userId: user.id, brandId: user.brandId, conversations: new Set() };
    this.clients.add(state);
    socket.send(JSON.stringify({ type: "ready" }));
    const heartbeat = setInterval(() => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "ping" }));
    }, 25000);
    socket.on("message", async (raw) => {
      try {
        const body = JSON.parse(String(raw)) as { type?: string; conversation_id?: string };
        if (body.type === "pong" || body.type === "ping") {
          if (body.type === "ping") socket.send(JSON.stringify({ type: "pong" }));
          return;
        }
        if (body.type === "subscribe" && body.conversation_id) {
          const parsed = z.string().uuid().safeParse(body.conversation_id);
          if (!parsed.success) return;
          const conversation = await this.prisma.conversation.findFirst({
            where: {
              id: parsed.data,
              brandId: state.brandId,
              brand: {
                status: "active",
                users: {
                  some: {
                    id: state.userId,
                    status: "active",
                    roles: {
                      some: {
                        role: {
                          brandId: state.brandId,
                          permissions: { some: { permission: { code: "conversation.read" } } },
                        },
                      },
                    },
                  },
                },
              },
            },
            select: { id: true },
          });
          if (socket.readyState !== socket.OPEN) return;
          if (!conversation) {
            socket.send(JSON.stringify({ type: "subscription_denied", conversation_id: parsed.data }));
            return;
          }
          state.conversations.add(conversation.id);
          socket.send(JSON.stringify({ type: "subscribed", conversation_id: conversation.id }));
        }
        if (body.type === "unsubscribe" && body.conversation_id) {
          state.conversations.delete(body.conversation_id);
        }
      } catch {
        // 忽略坏包
      }
    });
    socket.on("close", () => {
      clearInterval(heartbeat);
      this.clients.delete(state);
    });
  }
}
