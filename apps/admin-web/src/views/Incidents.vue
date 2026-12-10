<template>
  <div>
    <div class="page-head">
      <div>
        <h2>异常记录</h2>
        <p class="desc">边端超过 3 分钟没有心跳会开高优先级单。心跳恢复后单还在，要写原因才能关。</p>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="items" empty-text="没有异常">
      <el-table-column label="状态" width="100">
        <template #default="{ row }">{{ statusText(row.status) }}</template>
      </el-table-column>
      <el-table-column prop="title" label="标题" />
      <el-table-column prop="latest" label="最近记录" />
      <el-table-column label="" width="280">
        <template #default="{ row }">
          <el-button link @click="$router.push(`/incidents/${row.id}`)">详情</el-button>
          <div v-if="row.status !== 'resolved'" class="close">
            <el-input v-model="notes[row.id]" placeholder="关闭原因" />
            <el-button @click="close(row.id)">关闭</el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";

interface IncidentRow {
  id: string;
  status: string;
  title: string;
  latest: string;
}

const items = ref<IncidentRow[]>([]);
const notes = reactive<Record<string, string>>({});
const statusText = (status: string) => ({ open: "未关闭", acknowledged: "已接手", resolved: "已关闭" }[status] ?? status);

async function load(): Promise<void> {
  const data = await api<{ items: IncidentRow[] }>("/api/v1/incidents");
  items.value = data.items;
}

async function close(id: string): Promise<void> {
  try {
    await api(`/api/v1/incidents/${id}/resolve`, { method: "POST", body: JSON.stringify({ note: notes[id] ?? "" }) });
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "关闭失败");
  }
}

onMounted(() => load());
</script>

<style scoped>
.close { display: flex; gap: 8px; }
</style>

