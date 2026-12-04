<template>
  <div>
    <el-page-header @back="router.push('/customers')" content="客户详情" />
    <el-descriptions v-if="detail" :column="2" border class="block">
      <el-descriptions-item label="编号">{{ detail.customer_no }}</el-descriptions-item>
      <el-descriptions-item label="名称">{{ detail.display_name }}</el-descriptions-item>
      <el-descriptions-item label="状态">{{ detail.status }}</el-descriptions-item>
      <el-descriptions-item label="手机号">未核验</el-descriptions-item>
    </el-descriptions>
    <h3>平台身份</h3>
    <el-table :data="detail?.identities ?? []" empty-text="没有记录">
      <el-table-column prop="platform_code" label="平台" />
      <el-table-column prop="nickname" label="昵称" />
      <el-table-column prop="identity_status" label="身份" />
      <el-table-column prop="key_source" label="键来源" />
    </el-table>
    <p class="hint">弱身份和仅昵称不会自动查单，也不会自动回复。</p>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api";

const route = useRoute();
const router = useRouter();
const detail = ref<{
  customer_no: string;
  display_name: string;
  status: string;
  identities: { platform_code: string; nickname: string | null; identity_status: string; key_source: string }[];
} | null>(null);

onMounted(async () => {
  detail.value = await api(`/api/v1/customers/${String(route.params.id)}`);
});
</script>

<style scoped>
.block { margin: 16px 0; }
.hint { color: #667; }
</style>
