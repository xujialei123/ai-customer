<template>
  <div>
    <div class="page-head">
      <div>
        <h2>用户管理</h2>
        <p class="desc">品牌内后台账号。门店没有单独登录入口。</p>
      </div>
    </div>
    <section class="page-card">
      <el-table :data="rows" empty-text="没有记录">
        <el-table-column prop="name" label="姓名" />
        <el-table-column prop="email" label="邮箱" />
        <el-table-column label="状态" width="120">
          <template #default="{ row }">{{ statusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column label="角色">
          <template #default="{ row }">{{ roleNames(row) }}</template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";
import { statusLabel } from "../labels";

const rows = ref<{ name: string; email: string; status: string; roles: { name: string }[] }[]>([]);

function roleNames(row: { roles: { name: string }[] }): string {
  return row.roles.map((role) => role.name).join("、");
}

onMounted(async () => {
  rows.value = (await api<{ items: typeof rows.value }>("/api/v1/users")).items;
});
</script>
