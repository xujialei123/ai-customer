<template>
  <div>
    <div class="page-head">
      <div>
        <h2>角色</h2>
        <p class="desc">第一期只展示预置角色，不能在页面上新建门店客服角色。</p>
      </div>
    </div>
    <section class="page-card">
      <el-table :data="rows" empty-text="没有记录">
        <el-table-column prop="name" label="角色" width="160" />
        <el-table-column prop="code" label="编码" width="180" />
        <el-table-column label="权限">
          <template #default="{ row }">{{ row.permissions.join("、") }}</template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";

const rows = ref<{ name: string; code: string; permissions: string[] }[]>([]);
onMounted(async () => {
  rows.value = (await api<{ items: typeof rows.value }>("/api/v1/roles")).items;
});
</script>
