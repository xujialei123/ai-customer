<template>
  <div>
    <div class="page-head">
      <div>
        <h2>今日看板</h2>
        <p class="desc">数字来自当天业务事件重放，来源 {{ live?.source ?? "—" }}。没有满意度。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card" v-if="live">
      <el-row :gutter="16">
        <el-col :span="6"><el-statistic title="正式咨询" :value="live.total.consult_customers" /></el-col>
        <el-col :span="6"><el-statistic title="入站消息" :value="live.total.inbound_messages" /></el-col>
        <el-col :span="6"><el-statistic title="待接管" :value="live.waiting_takeovers" /></el-col>
        <el-col :span="6"><el-statistic title="账号异常" :value="live.account_incidents" /></el-col>
      </el-row>
    </section>
    <section class="page-card">
      <h3>平台</h3>
      <el-table :data="platforms" empty-text="今天还没有事件">
        <el-table-column prop="platform" label="平台" width="120" />
        <el-table-column prop="consult_customers" label="咨询人数" />
        <el-table-column prop="inbound_messages" label="入站" />
        <el-table-column prop="takeover_customers" label="转人工" />
        <el-table-column prop="ai_replies" label="AI 回复" />
        <el-table-column prop="human_replies" label="人工回复" />
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api } from "../api";

interface Live {
  date: string;
  source: string;
  waiting_takeovers: number;
  account_incidents: number;
  total: {
    consult_customers: number;
    inbound_messages: number;
    takeover_customers: number;
    ai_replies: number;
    human_replies: number;
  };
  platforms: { platform_code: string; counts: Live["total"] }[];
}

const live = ref<Live | null>(null);
const platforms = computed(() =>
  (live.value?.platforms ?? []).map((item) => ({
    platform: item.platform_code,
    ...item.counts,
  })),
);

async function load(): Promise<void> {
  live.value = await api<Live>("/api/v1/reports/today/live");
}

onMounted(() => load());
</script>

<style scoped>
.page-card { margin-top: 16px; }
h3 { margin: 0 0 12px; font-size: 15px; }
</style>
