<template>
  <div>
    <div class="page-head">
      <div>
        <h2>操作审计</h2>
        <p class="desc">关键操作记录。密钥类字段摘要里只写“已变更”。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
      <el-table :data="items" empty-text="还没有审计记录">
        <el-table-column label="时间" width="180">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="操作人" width="140">
          <template #default="{ row }">{{ row.actor?.name ?? "系统" }}</template>
        </el-table-column>
        <el-table-column label="动作" min-width="180">
          <template #default="{ row }">{{ auditActionLabel(row.action) }}</template>
        </el-table-column>
        <el-table-column label="对象类型" min-width="160">
          <template #default="{ row }">{{ auditObjectLabel(row.object_type) }}</template>
        </el-table-column>
        <el-table-column prop="object_id" label="对象" />
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";
import { auditActionLabel, auditObjectLabel } from "../labels";

interface AuditRow {
  id: string;
  action: string;
  object_type: string;
  object_id: string | null;
  created_at: string;
  actor: { name: string } | null;
}

const items = ref<AuditRow[]>([]);

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

async function load(): Promise<void> {
  const data = await api<{ items: AuditRow[] }>("/api/v1/audit-logs");
  items.value = data.items;
}

onMounted(() => load());
</script>
