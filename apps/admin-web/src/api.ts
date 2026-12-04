/** 接口统一信封。页面只使用 data，错误文案在 error.message。 */
export interface Envelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  trace_id: string;
}

const ACCESS = "aic_access";
const REFRESH = "aic_refresh";

/** 登录成功后记住两把令牌。放在 sessionStorage，关掉标签就失效。 */
export function saveSession(access: string, refresh: string): void {
  sessionStorage.setItem(ACCESS, access);
  sessionStorage.setItem(REFRESH, refresh);
}

/** 退出时清掉本标签里的令牌，避免下一个账号沿用。 */
export function clearSession(): void {
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(REFRESH);
}

/** 当前标签的访问令牌。还没登录时返回空字符串。 */
export function accessToken(): string {
  return sessionStorage.getItem(ACCESS) ?? "";
}

/**
 * 调用管理端接口。
 * 自动带上访问令牌，并把信封拆开：失败抛出服务端的中文说明，成功只把 data 交回去。
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  const token = accessToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...init, headers });
  const body = (await response.json()) as Envelope<T>;
  if (!response.ok || body.error) {
    // 访问令牌过期或无效：清会话并跳登录，避免页面只弹错、人不被带走。
    if (response.status === 401 || body.error?.code === "unauthorized") {
      clearSession();
      void import("./router").then(({ router }) => {
        if (router.currentRoute.value.path !== "/login") {
          void router.push("/login");
        }
      });
    }
    throw new Error(body.error?.message ?? "请求失败");
  }
  return body.data as T;
}
