<template>
  <div>
    <div class="page-head">
      <div>
        <h2>会话</h2>
        <p class="desc">只查看已经入库的会话。不能在这个页面伪造客户消息。</p>
      </div>
    </div>
    <section class="page-card">
      <el-table :data="rows" empty-text="没有记录" @row-click="open">
        <el-table-column prop="customer_name" label="客户" />
        <el-table-column prop="platform_code" label="平台" width="100" />
        <el-table-column prop="service_mode" label="模式" width="140" />
        <el-table-column prop="identity_status" label="身份" width="140" />
        <el-table-column prop="last_inbound_at" label="最近入站" />
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";

interface Row {
  id: string;
  customer_name: string;
  platform_code: string;
  service_mode: string;
  identity_status: string;
  last_inbound_at: string | null;
}

const router = useRouter();
const rows = ref<Row[]>([]);

onMounted(async () => {
  rows.value = (await api<{ items: Row[] }>("/api/v1/conversations")).items;
});

function open(row: Row): void {
  void router.push(`/conversations/${row.id}`);
}
</script>
