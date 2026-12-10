<template>
  <div class="shell" :class="{ 'menu-open': menuOpen, 'nav-collapsed': collapsed }">
    <div v-if="menuOpen" class="nav-mask" @click="menuOpen = false" />
    <aside class="sidebar" :class="{ open: menuOpen }">
      <div class="brand">
        <img class="brand-mark" :src="brandLogo" alt="AI Customer" />
        <div>
          <strong>AI Customer</strong>
          <small>客服管理平台</small>
        </div>
      </div>
      <nav class="menu scroll-y" @click="onNavClick">
        <section v-for="group in visibleGroups" :key="group.title" class="menu-group">
          <div class="menu-title">{{ group.title }}</div>
          <router-link
            v-for="item in group.items"
            :key="item.path"
            :to="item.path"
            class="menu-item"
            :title="item.label"
            :class="{ active: isActive(item.path) }"
          >
            <span class="menu-symbol" aria-hidden="true">◇</span><span class="menu-label">{{ item.label }}</span>
          </router-link>
        </section>
      </nav>
      <div class="sidebar-account" :title="session.me?.name">
        <el-avatar :size="30">{{ session.me?.name?.slice(0, 1) }}</el-avatar>
        <span class="menu-label">{{ session.me?.name }}</span>
      </div>
    </aside>
    <div class="frame">
      <header class="topbar">
        <div class="topbar-left">
          <button class="menu-toggle" type="button" aria-label="打开菜单" @click="menuOpen = !menuOpen">
            <span />
            <span />
            <span />
          </button>
          <el-button class="collapse-toggle" text :aria-expanded="!collapsed" @click="collapsed = !collapsed">{{ collapsed ? "展开导航" : "折叠导航" }}</el-button>
          <div class="crumb">{{ currentGroup?.title }} <span aria-hidden="true">/</span> {{ currentLabel }}</div>
        </div>
        <div class="topbar-right">
          <el-button @click="searchOpen = true">搜索页面</el-button>
          <router-link v-if="session.permissions.includes('incident.read')" to="/notifications">通知</router-link>
          <router-link v-if="session.permissions.includes('monitor.read')" to="/monitor">运行监控</router-link>
          <el-button text @click="logout">退出</el-button>
        </div>
      </header>
      <main class="content" :class="{ 'content-flush': isWorkspace }">
        <div class="content-inner" :class="isWorkspace ? 'content-workspace' : 'scroll-y'">
          <router-view />
        </div>
      </main>
    </div>
    <el-dialog v-model="searchOpen" title="搜索页面" width="min(480px, 94vw)" @opened="searchInput?.focus()" @closed="query = ''">
      <el-input ref="searchInput" v-model="query" aria-label="搜索页面名称" placeholder="输入页面名称" />
      <nav class="search-results" aria-label="搜索结果">
        <router-link v-for="item in searchResults" :key="item.path" :to="item.path" @click="searchOpen = false">{{ item.label }}</router-link>
        <span v-if="!searchResults.length" class="muted">没有匹配的页面</span>
      </nav>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { clearSession } from "../api";
import { useSession } from "../session";

interface MenuItem {
  path: string;
  label: string;
  permission: string;
}

interface MenuGroup {
  title: string;
  items: MenuItem[];
}

const route = useRoute();
const router = useRouter();
const session = useSession();
const brandLogo = `${import.meta.env.BASE_URL}ai-customer.svg`;
const menuOpen = ref(false);
const collapsed = ref(false);
const searchOpen = ref(false);
const query = ref("");
const searchInput = ref<{ focus: () => void } | null>(null);

const groups: MenuGroup[] = [
  {
    title: "入门",
    items: [{ path: "/guide", label: "使用引导", permission: "config.read" }],
  },
  {
    title: "接待",
    items: [
      { path: "/dashboard", label: "今日看板", permission: "report.read" },
      { path: "/workspace", label: "工作台", permission: "conversation.read" },
      { path: "/takeovers", label: "接管队列", permission: "conversation.read" },
      { path: "/conversations", label: "会话", permission: "conversation.read" },
      { path: "/customers", label: "客户", permission: "customer.read" },
      { path: "/orders", label: "订单查询", permission: "order.read" },
    ],
  },
  {
    title: "组织与边端",
    items: [
      { path: "/stores", label: "门店", permission: "store.read" },
      { path: "/staff", label: "业务人员", permission: "store.read" },
      { path: "/accounts", label: "平台账号", permission: "channel.read" },
      { path: "/platform-recording", label: "平台录制", permission: "channel.write" },
      { path: "/edge", label: "边端", permission: "rpa.read" },
      { path: "/agents", label: "客服", permission: "agent.read" },
      { path: "/users", label: "用户", permission: "user.read" },
      { path: "/roles", label: "角色", permission: "user.read" },
    ],
  },
  {
    title: "AI 与知识",
    items: [
      { path: "/ai-reply", label: "自动回复", permission: "config.read" },
      { path: "/handover-words", label: "转人工词", permission: "config.read" },
      { path: "/rules", label: "规则", permission: "rule.read" },
      { path: "/products", label: "商品映射", permission: "product.read" },
      { path: "/knowledge", label: "知识库", permission: "knowledge.read" },
      { path: "/prompts", label: "Prompt", permission: "prompt.read" },
      { path: "/ai-runs", label: "AI 运行", permission: "ai.read" },
      { path: "/models", label: "模型配置", permission: "ai.config" },
    ],
  },
  {
    title: "运营与系统",
    items: [
      { path: "/reports", label: "日报", permission: "report.read" },
      { path: "/monitor", label: "监控", permission: "monitor.read" },
      { path: "/audit", label: "审计", permission: "audit.read" },
      { path: "/notifications", label: "通知 · 值班群", permission: "incident.read" },
      { path: "/incidents", label: "异常", permission: "incident.read" },
      { path: "/configs", label: "业务配置", permission: "config.read" },
    ],
  },
];

const visibleGroups = computed(() =>
  groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => session.permissions.includes(item.permission)),
    }))
    .filter((group) => group.items.length > 0),
);

const flatMenus = computed(() => visibleGroups.value.flatMap((group) => group.items));
const currentGroup = computed(() => visibleGroups.value.find((group) => group.items.some((item) => isActive(item.path))));
const searchResults = computed(() => flatMenus.value.filter((item) => item.label.toLowerCase().includes(query.value.trim().toLowerCase())));
const currentLabel = computed(() => flatMenus.value.find((item) => isActive(item.path))?.label ?? "管理后台");
const isWorkspace = computed(() => route.path.startsWith("/workspace"));

function isActive(path: string): boolean {
  return route.path === path || route.path.startsWith(`${path}/`);
}

function onNavClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (target?.closest("a")) menuOpen.value = false;
}

watch(() => route.fullPath, () => {
  menuOpen.value = false;
});

onMounted(async () => {
  if (!session.loaded) await session.load();
});

function logout(): void {
  clearSession();
  session.reset();
  void router.push("/login");
}
</script>

<style scoped>
.sidebar-account { display: flex; align-items: center; gap: 10px; padding: 12px; border-top: 1px solid var(--border); color: var(--text-primary); }
.menu-symbol { margin-right: 8px; color: var(--accent); }
.search-results { display: grid; max-height: 45vh; overflow: auto; margin-top: 12px; }
.search-results a { padding: 9px 12px; border-radius: var(--radius-sm); }
.search-results a:hover, .search-results a:focus-visible { background: var(--accent-soft); }
@media (min-width: 901px) {
  .shell.nav-collapsed { grid-template-columns: 64px minmax(0, 1fr); }
  .nav-collapsed .brand > div, .nav-collapsed .menu-title { display: none; }
  .nav-collapsed .menu-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .nav-collapsed .menu-symbol { margin: 0; }
}
@media (max-width: 900px) { .collapse-toggle { display: none; } }
</style>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-width) 1fr;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--bg-page);
}

.sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--bg-surface);
  color: var(--text-primary);
  border-right: 1px solid var(--border);
  z-index: 40;
}

.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  height: var(--header-height);
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
}

.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}

.brand strong {
  display: block;
  font-size: 14px;
  color: var(--text-primary);
}

.brand small {
  display: block;
  color: var(--text-secondary);
  font-size: 12px;
}

.menu {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 12px 10px 24px;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.28) transparent;
}

.menu::-webkit-scrollbar {
  width: 8px;
}

.menu::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.28);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
}

.menu::-webkit-scrollbar-track {
  background: transparent;
}

.menu-group + .menu-group {
  margin-top: 18px;
}

.menu-title {
  padding: 0 10px 6px;
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.menu-item {
  display: block;
  padding: 8px 10px;
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 13px;
  margin-bottom: 2px;
}

.menu-item:hover {
  background: var(--bg-page);
  color: var(--accent);
}

.menu-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.frame {
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.topbar {
  height: var(--header-height);
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.menu-toggle {
  display: none;
  width: 36px;
  height: 36px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-surface);
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
}

.menu-toggle span {
  display: block;
  height: 2px;
  background: var(--text-primary);
  border-radius: 1px;
}

.crumb {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.user {
  color: var(--text-secondary);
  font-size: 13px;
}

.content {
  flex: 1;
  min-height: 0;
  padding: 20px 24px 28px;
}

.content-flush {
  padding: 0;
}

.content-inner {
  height: 100%;
  min-height: 0;
}

.content-workspace {
  height: 100%;
  overflow: hidden;
}

.nav-mask {
  display: none;
}

@media (max-width: 900px) {
  .shell {
    grid-template-columns: 1fr;
  }

  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    width: min(280px, 86vw);
    transform: translateX(-105%);
    transition: transform 0.2s ease;
    box-shadow: none;
  }

  .sidebar.open {
    transform: translateX(0);
    box-shadow: 8px 0 24px rgba(15, 23, 42, 0.28);
  }

  .nav-mask {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 30;
    background: rgba(15, 23, 42, 0.45);
  }

  .menu-toggle {
    display: flex;
  }

  .topbar {
    padding: 0 12px;
  }

  .user {
    max-width: 88px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .content {
    padding: 12px;
  }
}
</style>
