<template>
  <div>
    <div class="page-head">
      <div>
        <h2>客户</h2>
        <p class="desc">品牌统一客户视图。手机号默认脱敏。</p>
      </div>
    </div>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
    <section class="page-card" v-loading="loading">
      <div class="filters">
        <el-input v-model="query" clearable aria-label="搜索客户" placeholder="搜索客户名称或编号" />
        <el-select v-model="status" aria-label="客户状态" placeholder="全部状态" clearable>
          <el-option v-for="value in statuses" :key="value" :label="statusLabel(value)" :value="value" />
        </el-select>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </div>
      <el-table :data="pageRows" :empty-text="error ? '客户列表暂不可用' : '没有匹配的客户'">
        <el-table-column prop="customer_no" label="编号" width="180" />
        <el-table-column label="客户">
          <template #default="{ row }">
            <router-link :to="`/customers/${row.id}`" class="customer-link">
              <el-avatar :size="28">{{ row.display_name?.slice(0, 1) }}</el-avatar>
              {{ row.display_name }}
            </router-link>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="120">
          <template #default="{ row }">{{ statusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column prop="last_inbound_at" label="最近入站" />
      </el-table>
      <el-pagination v-model:current-page="page" :page-size="pageSize" :total="filtered.length" layout="total, prev, pager, next" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { api } from "../api";
import { statusLabel } from "../labels";

interface Row {
  id: string;
  customer_no: string;
  display_name: string;
  status: string;
  last_inbound_at: string | null;
}

const rows = ref<Row[]>([]);
const loading = ref(false);
const error = ref("");
const query = ref("");
const status = ref("");
const page = ref(1);
const pageSize = 20;
const statuses = computed(() => [...new Set(rows.value.map((row) => row.status))]);
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase();
  return rows.value.filter((row) => (!status.value || row.status === status.value) &&
    (!term || [row.customer_no, row.display_name].some((value) => value?.toLowerCase().includes(term))));
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));

watch([query, status], () => { page.value = 1; });

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    rows.value = (await api<{ items: Row[] }>("/api/v1/customers")).items;
    page.value = 1;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "客户加载失败，请重试";
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.filters .el-input { width: min(100%, 300px); }
.filters .el-select { width: 150px; }
.customer-link { display: inline-flex; align-items: center; gap: 8px; color: var(--accent); }
.el-pagination { justify-content: flex-end; margin-top: 16px; }
</style>
