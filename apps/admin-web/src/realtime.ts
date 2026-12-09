import { accessToken, api } from "./api";

/** 工作台 WebSocket。先换一次性票据再连。断线后指数退避重连，最多等 30 秒。 */
export function connectWorkspaceSocket(input: {
  onReady?: () => void;
  onMessage?: (body: unknown) => void;
}): { subscribe: (conversationId: string) => void; close: () => void } {
  let socket: WebSocket | null = null;
  let closed = false;
  let ready = false;
  let attempt = 0;
  let timer: number | undefined;
  const pending = new Set<string>();

  const open = async () => {
    if (closed) return;
    const token = accessToken();
    if (!token) return;
    let ticket = "";
    try {
      const issued = await api<{ ticket: string }>("/api/v1/auth/ws-ticket", { method: "POST", body: "{}" });
      ticket = issued.ticket;
    } catch {
      ticket = "";
    }
    if (closed) return;
    const query = ticket
      ? `ticket=${encodeURIComponent(ticket)}`
      : `token=${encodeURIComponent(token)}`;
    // 同源 /ws/：生产经 Nginx 反代到本机 3001；开发经 Vite proxy。不直连公网 3001。
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/?${query}`;
    socket = new WebSocket(url);
    socket.addEventListener("message", (event) => {
      try {
        const body = JSON.parse(String(event.data)) as { type?: string };
        if (body.type === "ping") {
          socket?.send(JSON.stringify({ type: "pong" }));
          return;
        }
        if (body.type === "ready") {
          ready = true;
          attempt = 0;
          for (const id of pending) socket?.send(JSON.stringify({ type: "subscribe", conversation_id: id }));
          input.onReady?.();
        }
        input.onMessage?.(body);
      } catch {
        // ignore
      }
    });
    socket.addEventListener("close", () => {
      ready = false;
      if (closed) return;
      attempt += 1;
      const wait = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 4));
      timer = window.setTimeout(() => {
        void open();
      }, wait);
    });
  };

  void open();
  return {
    subscribe(conversationId: string) {
      pending.add(conversationId);
      if (ready && socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "subscribe", conversation_id: conversationId }));
      }
    },
    close() {
      closed = true;
      if (timer) window.clearTimeout(timer);
      socket?.close();
    },
  };
}
