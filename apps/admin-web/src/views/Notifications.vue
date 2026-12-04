<template>
  <div>
    <div class="page-head">
      <div>
        <h2>通知</h2>
        <p class="desc">{{ hint }}</p>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="items" empty-text="还没有企业微信通知">
      <el-table-column label="状态" width="120">
        <template #default="{ row }">{{ statusText(row.status) }}</template>
      </el-table-column>
      <el-table-column label="已读" width="80">
        <template #default="{ row }">{{ row.read ? "是" : "否" }}</template>
      </el-table-column>
      <el-table-column prop="markdown" label="正文" />
      <el-table-column label="时间" width="200">
        <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
      </el-table-column>
      <el-table-column label="" width="100">
        <template #default="{ row }">
          <el-button v-if="!row.read" link @click="markRead(row.id)">标已读</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";

interface Notice {
  id: string;
  status: string;
  markdown: string;
  created_at: string;
  read: boolean;
}

const hint = ref("正在读取企业微信配置");
const items = ref<Notice[]>([]);

const statusText = (status: string) => ({ unsent: "未发送", sent: "已发送", failed: "发送失败", pending: "处理中" }[status] ?? status);

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

async function loadList(): Promise<void> {
  const data = await api<{ items: Notice[] }>("/api/v1/notifications");
  items.value = data.items;
}

async function markRead(id: string): Promise<void> {
  await api(`/api/v1/notifications/${id}/read`, { method: "POST", body: "{}" });
  await loadList();
}

onMounted(async () => {
  const settings = await api<{ configured: boolean; tail: string | null }>("/api/v1/settings/wecom");
  hint.value = settings.configured
    ? `已配置值班群，地址只显示末四位 ${settings.tail ?? ""}。群里回复不会改变会话。`
    : "还没配置企业微信。升级只会记成未发送，不会假装已经发到群里。";
  await loadList();
});
</script>

