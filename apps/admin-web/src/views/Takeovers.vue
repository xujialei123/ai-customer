<template>
  <div>
    <div class="page-head">
      <div>
        <h2>接管队列</h2>
        <p class="desc">认领请到工作台打开会话后点「接管」。这里只看队列。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
      <el-table :data="items" empty-text="当前没有待处理接管">
        <el-table-column prop="customer_name" label="顾客" width="140" />
        <el-table-column prop="platform_code" label="平台" width="100" />
        <el-table-column prop="reason_code" label="原因" width="140" />
        <el-table-column prop="status" label="状态" width="100" />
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
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";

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
