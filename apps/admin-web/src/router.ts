import { createRouter, createWebHistory } from "vue-router";
import { accessToken, clearSession } from "./api";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: () => import("./views/Login.vue") },
    {
      path: "/",
      component: () => import("./views/Shell.vue"),
      children: [
        { path: "", redirect: "/dashboard" },
        { path: "dashboard", meta: { permission: "report.read" }, component: () => import("./views/Dashboard.vue") },
        { path: "guide", meta: { permission: "config.read" }, component: () => import("./views/Guide.vue") },
        { path: "workspace", meta: { permission: "conversation.read" }, component: () => import("./views/Workspace.vue") },
        { path: "takeovers", meta: { permission: "conversation.read" }, component: () => import("./views/Takeovers.vue") },
        { path: "conversations", meta: { permission: "conversation.read" }, component: () => import("./views/Conversations.vue") },
        { path: "conversations/:id", meta: { permission: "conversation.read" }, component: () => import("./views/ConversationDetail.vue") },
        { path: "customers", meta: { permission: "customer.read" }, component: () => import("./views/Customers.vue") },
        { path: "customers/:id", meta: { permission: "customer.read" }, component: () => import("./views/CustomerDetail.vue") },
        { path: "stores", meta: { permission: "store.read" }, component: () => import("./views/Stores.vue") },
        { path: "staff", meta: { permission: "store.read" }, component: () => import("./views/Staff.vue") },
        { path: "accounts", meta: { permission: "channel.read" }, component: () => import("./views/Accounts.vue") },
        { path: "platform-recording", meta: { permission: "channel.write" }, component: () => import("./views/PlatformRecording.vue") },
        { path: "edge", meta: { permission: "rpa.read" }, component: () => import("./views/Edge.vue") },
        { path: "ai-reply", meta: { permission: "config.read" }, component: () => import("./views/AiReply.vue") },
        { path: "handover-words", meta: { permission: "config.read" }, component: () => import("./views/HandoverWords.vue") },
        { path: "configs", meta: { permission: "config.read" }, component: () => import("./views/Configs.vue") },
        { path: "rules", meta: { permission: "rule.read" }, component: () => import("./views/Rules.vue") },
        { path: "products", meta: { permission: "product.read" }, component: () => import("./views/Products.vue") },
        { path: "knowledge", meta: { permission: "knowledge.read" }, component: () => import("./views/Knowledge.vue") },
        { path: "prompts", meta: { permission: "prompt.read" }, component: () => import("./views/Prompts.vue") },
        { path: "ai-runs", meta: { permission: "ai.read" }, component: () => import("./views/AiRuns.vue") },
        { path: "models", meta: { permission: "ai.config" }, component: () => import("./views/Models.vue") },
        { path: "orders", meta: { permission: "order.read" }, component: () => import("./views/Orders.vue") },
        { path: "agents", meta: { permission: "agent.read" }, component: () => import("./views/Agents.vue") },
        { path: "reports", meta: { permission: "report.read" }, component: () => import("./views/Reports.vue") },
        { path: "monitor", meta: { permission: "monitor.read" }, component: () => import("./views/Monitor.vue") },
        { path: "audit", meta: { permission: "audit.read" }, component: () => import("./views/Audit.vue") },
        { path: "notifications", meta: { permission: "incident.read" }, component: () => import("./views/Notifications.vue") },
        { path: "incidents", meta: { permission: "incident.read" }, component: () => import("./views/Incidents.vue") },
        { path: "incidents/:id", meta: { permission: "incident.read" }, component: () => import("./views/IncidentDetail.vue") },
        { path: "users", meta: { permission: "user.read" }, component: () => import("./views/Users.vue") },
        { path: "roles", meta: { permission: "user.read" }, component: () => import("./views/Roles.vue") },
        { path: "forbidden", component: () => import("./views/Forbidden.vue") },
      ],
    },
  ],
});

router.beforeEach(async (to) => {
  if (to.path === "/login") return true;
  if (!accessToken()) {
    // 保留企微深链等目标地址，登录后回跳。
    return { path: "/login", query: { next: to.fullPath } };
  }
  const permission = to.meta.permission as string | undefined;
  if (!permission) return true;
  const { useSession } = await import("./session");
  const session = useSession();
  try {
    if (!session.loaded) await session.load();
  } catch {
    // /me 401 等登录失效：清会话并回登录页，避免导航未捕获异常卡死。
    clearSession();
    session.reset();
    return { path: "/login", query: { next: to.fullPath } };
  }
  if (!session.permissions.includes(permission)) return "/forbidden";
  return true;
});
