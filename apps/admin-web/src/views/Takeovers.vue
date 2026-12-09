<template>
  <div>
    <div class="page-head">
      <div>
        <h2>接管队列</h2>
        <p class="desc">认领请到工作台打开会话后点「接管」。这里只看队列。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card desktop-table">
      <el-table :data="items" empty-text="当前没有待处理接管">
        <el-table-column prop="customer_name" label="顾客" width="140" />
        <el-table-column label="平台" width="100">
          <template #default="{ row }">{{ platformLabel(row.platform_code) }}</template>
        </el-table-column>
        <el-table-column label="原因" min-width="140">
          <template #default="{ row }">{{ takeoverReasonLabel(row.reason_code) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">{{ statusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column prop="summary_text" label="摘要" />
        <el-table-column label="指派" width="120">
          <template #default="{ row }">{{ row.assignee?.name ?? "—" }}</template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <el-button link @click="go(row.conversation_id)">打开</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>
    <section class="mobile-list">
      <p v-if="items.length === 0" class="empty">当前没有待处理接管</p>
      <article v-for="row in items" :key="row.id" class="card">
        <div class="card-top">
          <strong>{{ row.customer_name }}</strong>
          <span class="tag">{{ statusLabel(row.status) }}</span>
        </div>
        <p class="meta">{{ platformLabel(row.platform_code) }} · {{ takeoverReasonLabel(row.reason_code) }}</p>
        <p class="summary">{{ row.summary_text || "无摘要" }}</p>
        <p class="meta">指派：{{ row.assignee?.name ?? "—" }}</p>
        <el-button type="primary" class="open-btn" @click="go(row.conversation_id)">打开工作台</el-button>
      </article>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";
import { platformLabel, statusLabel, takeoverReasonLabel } from "../labels";

interface TakeoverRow {
  id: string;
  conversation_id: string;
  customer_name: string;
  platform_code: string;
  reason_code: string;
  status: string;
  summary_text: string | null;
  assignee: { name: string } | null;
}

const router = useRouter();
const items = ref<TakeoverRow[]>([]);

async function load(): Promise<void> {
  const data = await api<{ items: TakeoverRow[] }>("/api/v1/takeovers");
  items.value = data.items;
}

function go(conversationId: string): void {
  void router.push(`/workspace?conversation=${conversationId}`);
}

onMounted(() => load());
</script>

<style scoped>
.mobile-list {
  display: none;
}
.empty {
  color: var(--text-secondary);
  margin: 0;
}
.card {
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px;
  margin-bottom: 10px;
}
.card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.tag {
  font-size: 12px;
  color: var(--accent);
  background: var(--accent-soft);
  padding: 2px 8px;
  border-radius: 999px;
}
.meta {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.summary {
  margin: 8px 0;
  font-size: 14px;
  line-height: 1.5;
  word-break: break-word;
}
.open-btn {
  width: 100%;
  margin-top: 4px;
}
@media (max-width: 900px) {
  .desktop-table {
    display: none;
  }
  .mobile-list {
    display: block;
  }
}
</style>
