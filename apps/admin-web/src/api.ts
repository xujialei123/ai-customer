/** 接口统一信封。页面只使用 data，错误文案在 error.message。 */
export interface Envelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  trace_id: string;
}

const ACCESS = "aic_access";
const REFRESH = "aic_refresh";

/** 把旧版 sessionStorage 令牌迁到 localStorage（只迁一次）。 */
function migrateSessionStorage(): void {
  const access = sessionStorage.getItem(ACCESS);
  const refresh = sessionStorage.getItem(REFRESH);
  if (!access || !refresh) return;
  if (!localStorage.getItem(ACCESS)) {
    localStorage.setItem(ACCESS, access);
    localStorage.setItem(REFRESH, refresh);
  }
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(REFRESH);
}
migrateSessionStorage();

/** 登录成功后记住两把令牌。用 localStorage，企微深链新开标签/重开浏览器仍保持登录。 */
export function saveSession(access: string, refresh: string): void {
  localStorage.setItem(ACCESS, access);
  localStorage.setItem(REFRESH, refresh);
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(REFRESH);
}

/** 退出时清掉令牌，避免下一个账号沿用。 */
export function clearSession(): void {
  localStorage.removeItem(ACCESS);
  localStorage.removeItem(REFRESH);
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(REFRESH);
}

/** 当前访问令牌。还没登录时返回空字符串。兼容迁移前写在 sessionStorage 的值。 */
export function accessToken(): string {
  return localStorage.getItem(ACCESS) ?? sessionStorage.getItem(ACCESS) ?? "";
}

function refreshToken(): string {
  return localStorage.getItem(REFRESH) ?? sessionStorage.getItem(REFRESH) ?? "";
}

let refreshInFlight: Promise<boolean> | null = null;

/** 用 refresh 轮换一对新令牌。失败则清会话。 */
async function tryRefresh(): Promise<boolean> {
  const current = refreshToken();
  if (!current) return false;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetch("/api/v1/auth/refresh", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refresh_token: current }),
        });
        const body = (await response.json()) as Envelope<{
          access_token: string;
          refresh_token: string;
        }>;
        if (!response.ok || body.error || !body.data?.access_token || !body.data.refresh_token) {
          clearSession();
          return false;
        }
        saveSession(body.data.access_token, body.data.refresh_token);
        return true;
      } catch {
        clearSession();
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

function goLogin(): void {
  void import("./router").then(({ router }) => {
    const route = router.currentRoute.value;
    if (route.path === "/login") return;
    void router.push({ path: "/login", query: { next: route.fullPath } });
  });
}

/**
 * 调用管理端接口。
 * 自动带上访问令牌；401 时先尝试 refresh，仍失败再回登录页。
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  const token = accessToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...init, headers });
  const body = (await response.json()) as Envelope<T>;
  if (response.ok && !body.error) return body.data as T;

  const unauthorized = response.status === 401 || body.error?.code === "unauthorized";
  if (unauthorized && !path.includes("/auth/refresh") && !path.includes("/auth/login")) {
    const renewed = await tryRefresh();
    if (renewed) {
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set("content-type", "application/json");
      retryHeaders.set("authorization", `Bearer ${accessToken()}`);
      const retry = await fetch(path, { ...init, headers: retryHeaders });
      const retryBody = (await retry.json()) as Envelope<T>;
      if (retry.ok && !retryBody.error) return retryBody.data as T;
    }
    clearSession();
    goLogin();
  }

  throw new Error(body.error?.message ?? "请求失败");
}
