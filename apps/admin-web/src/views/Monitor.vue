<template>
  <div>
    <div class="page-head">
      <div>
        <h2>监控</h2>
        <p class="desc">
          整体状态 {{ overview ? statusLabel(overview.status) : "—" }}。
          自动发送：{{ autoSendLabel }}。
        </p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
    <el-descriptions v-if="overview" :column="2" border>
      <el-descriptions-item label="API">{{ statusLabel(overview.dependencies.api) }}</el-descriptions-item>
      <el-descriptions-item label="数据库">{{ statusLabel(overview.dependencies.database) }}</el-descriptions-item>
      <el-descriptions-item label="Redis">{{ statusLabel(overview.dependencies.redis) }}</el-descriptions-item>
      <el-descriptions-item label="磁盘">{{ statusLabel(overview.dependencies.disk.level) }}</el-descriptions-item>
      <el-descriptions-item label="聊天模型">{{ overview.dependencies.llm.chat_configured ? "已配置" : "未配置" }}</el-descriptions-item>
      <el-descriptions-item label="嵌入模型">{{ overview.dependencies.llm.embedding_configured ? "已配置" : "未配置" }}</el-descriptions-item>
      <el-descriptions-item label="待接管">{{ overview.queues.waiting_takeovers }}</el-descriptions-item>
      <el-descriptions-item label="边端任务">{{ overview.queues.pending_rpa_tasks }}</el-descriptions-item>
      <el-descriptions-item label="未关异常">{{ overview.queues.open_incidents }}</el-descriptions-item>
      <el-descriptions-item label="自动发送">{{ autoSendLabel }}</el-descriptions-item>
    </el-descriptions>
    </section>
    <section class="page-card page-section">
      <h3>边端</h3>
      <el-table :data="overview?.workers ?? []" empty-text="没有边端">
        <el-table-column prop="code" label="编号" />
        <el-table-column label="角色" width="100">
          <template #default="{ row }">{{ workerRoleLabel(row.role) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">{{ statusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column label="最近心跳">
          <template #default="{ row }">{{ row.last_heartbeat_at ? formatTime(row.last_heartbeat_at) : "—" }}</template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api } from "../api";
import { statusLabel, workerRoleLabel } from "../labels";

interface Overview {
  status: string;
  dependencies: {
    api: string;
    database: string;
    redis: string;
    disk: { level: string };
    llm: { chat_configured: boolean; embedding_configured: boolean; auto_send_enabled?: boolean };
  };
  queues: {
    waiting_takeovers: number;
    pending_rpa_tasks: number;
    open_incidents: number;
    ai_outbound_send?: string;
  };
  workers: { code: string; role: string; status: string; last_heartbeat_at: string | null }[];
}

const overview = ref<Overview | null>(null);

const autoSendLabel = computed(() => {
  const queue = overview.value?.queues.ai_outbound_send;
  if (queue === "enabled" || overview.value?.dependencies.llm.auto_send_enabled) return "已开闸";
  if (queue === "whitelist_only") return "已开闸"; // 兼容旧 API
  return "关闭";
});

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

async function load(): Promise<void> {
  overview.value = await api<Overview>("/api/v1/monitor/overview");
}

onMounted(() => load());
</script>

<style scoped>
h3 { margin: 0 0 12px; font-size: 15px; }
</style>

