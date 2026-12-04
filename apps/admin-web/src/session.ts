import { defineStore } from "pinia";
import { api } from "./api";

/** 当前登录人。菜单和按钮都看 permissions，不在页面里再写一套角色判断。 */
export interface Me {
  id: string;
  name: string;
  email: string;
  roles: { code: string; name: string }[];
  permissions: string[];
}

/** 登录态。路由守卫进页面前会 load 一次，退出时 reset，避免菜单还停在上一个账号。 */
export const useSession = defineStore("session", {
  state: () => ({
    me: null as Me | null,
    loaded: false,
  }),
  getters: {
    permissions: (state) => state.me?.permissions ?? [],
  },
  actions: {
    /** 向 /me 要当前用户和权限。失败会把异常抛给调用方（路由会接到登录页）。 */
    async load(): Promise<void> {
      this.loaded = false;
      this.me = await api<Me>("/api/v1/me");
      this.loaded = true;
    },
    /** 只清内存里的登录态。令牌由 clearSession 负责。 */
    reset(): void {
      this.me = null;
      this.loaded = false;
    },
  },
});
