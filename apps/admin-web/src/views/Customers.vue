<template>
  <div>
    <div class="page-head">
      <div>
        <h2>客户</h2>
        <p class="desc">品牌统一客户视图。手机号默认脱敏。</p>
      </div>
    </div>
    <section class="page-card">
      <el-table :data="rows" empty-text="没有记录" @row-click="open">
        <el-table-column prop="customer_no" label="编号" width="180" />
        <el-table-column prop="display_name" label="名称" />
        <el-table-column label="状态" width="120">
          <template #default="{ row }">{{ statusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column prop="last_inbound_at" label="最近入站" />
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";
import { statusLabel } from "../labels";

interface Row {
  id: string;
  customer_no: string;
  display_name: string;
  status: string;
  last_inbound_at: string | null;
}

const router = useRouter();
const rows = ref<Row[]>([]);

onMounted(async () => {
  rows.value = (await api<{ items: Row[] }>("/api/v1/customers")).items;
});

function open(row: Row): void {
  void router.push(`/customers/${row.id}`);
}
</script>
