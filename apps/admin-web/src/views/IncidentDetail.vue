<template>
  <div>
    <div class="toolbar">
      <h2>异常详情</h2>
      <el-button @click="$router.push('/incidents')">返回列表</el-button>
    </div>
    <template v-if="detail">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ statusText(detail.status) }}</el-descriptions-item>
        <el-descriptions-item label="类型">{{ detail.incident_type }}</el-descriptions-item>
        <el-descriptions-item label="等级">{{ detail.severity }}</el-descriptions-item>
        <el-descriptions-item label="资源">{{ detail.resource_type }} / {{ detail.resource_id }}</el-descriptions-item>
        <el-descriptions-item label="打开时间">{{ formatTime(detail.opened_at) }}</el-descriptions-item>
      </el-descriptions>
      <h3>时间线</h3>
      <el-timeline>
        <el-timeline-item v-for="item in detail.events" :key="item.id" :timestamp="formatTime(item.created_at)">
          [{{ item.kind }}] {{ item.message }}
        </el-timeline-item>
      </el-timeline>
      <div v-if="detail.status !== 'resolved'" class="close">
        <el-input v-model="note" placeholder="关闭原因" />
        <el-button type="primary" @click="resolve">关闭</el-button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { api } from "../api";

interface Detail {
  id: string;
  title: string;
  status: string;
  severity: string;
  incident_type: string;
  resource_type: string;
  resource_id: string;
  opened_at: string;
  events: { id: string; kind: string; message: string; created_at: string }[];
}

const route = useRoute();
const router = useRouter();
const detail = ref<Detail | null>(null);
const note = ref("");
const statusText = (status: string) => ({ open: "未关闭", acknowledged: "已接手", resolved: "已关闭" }[status] ?? status);

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(value));
}

async function load(): Promise<void> {
  detail.value = await api<Detail>(`/api/v1/incidents/${route.params.id}`);
}

async function resolve(): Promise<void> {
  try {
    await api(`/api/v1/incidents/${route.params.id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ note: note.value }),
    });
    ElMessage.success("已关闭");
    void router.push("/incidents");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "关闭失败");
  }
}

onMounted(() => load());
</script>

<style scoped>
.toolbar { display: flex; justify-content: space-between; align-items: center; }
.close { display: flex; gap: 8px; margin-top: 16px; }
</style>
