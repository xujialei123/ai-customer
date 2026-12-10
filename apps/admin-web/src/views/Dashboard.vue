<template>
  <div>
    <div class="page-head">
      <div>
        <h2>今日看板</h2>
        <p class="desc">{{ live?.date ?? "今日接待与渠道概况" }}</p>
      </div>
      <el-button :loading="loading" @click="load">刷新</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <el-skeleton v-if="loading && !live" :rows="4" animated />
    <section v-if="live" class="metrics" aria-label="今日指标">
      <div v-for="metric in metrics" :key="metric.title" class="page-card metric">
        <el-statistic :title="metric.title" :value="metric.value" />
      </div>
    </section>
    <div v-if="live" class="chart-grid">
      <section class="page-card">
        <h3>各渠道正式咨询人数</h3>
        <p v-if="!platforms.length" class="muted">今日暂无渠道记录</p>
        <div v-for="row in platforms" :key="row.platform" class="bar-row">
          <span>{{ row.platform }}</span>
          <meter :value="row.consult_customers" :max="channelMax" :aria-label="row.platform + ' 正式咨询人数'" />
          <strong>{{ row.consult_customers }}</strong>
        </div>
      </section>
      <section class="page-card">
        <h3>AI 与人工回复构成</h3>
        <template v-if="replyTotal">
          <div class="reply-bar" aria-hidden="true"><span :style="{ width: aiShare + '%' }" /></div>
          <p class="reply-labels"><span>AI {{ live.total.ai_replies }} 条</span><span>人工 {{ live.total.human_replies }} 条</span></p>
        </template>
        <p v-else class="muted">今日暂无回复记录</p>
      </section>
    </div>
    <section v-if="live" class="page-card">
      <h3>渠道接待明细</h3>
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
const loading = ref(false);
const error = ref("");
const metrics = computed(() => live.value ? [
  { title: "正式咨询", value: live.value.total.consult_customers },
  { title: "入站消息", value: live.value.total.inbound_messages },
  { title: "AI 回复", value: live.value.total.ai_replies },
  { title: "人工回复", value: live.value.total.human_replies },
  { title: "转人工", value: live.value.total.takeover_customers },
  { title: "待接管", value: live.value.waiting_takeovers },
  { title: "账号异常", value: live.value.account_incidents },
] : []);
const platforms = computed(() =>
  (live.value?.platforms ?? []).map((item) => ({
    platform: item.platform_code,
    ...item.counts,
  })),
);
const channelMax = computed(() => Math.max(1, ...platforms.value.map((row) => row.consult_customers)));
const replyTotal = computed(() => (live.value?.total.ai_replies ?? 0) + (live.value?.total.human_replies ?? 0));
const aiShare = computed(() => replyTotal.value ? 100 * (live.value?.total.ai_replies ?? 0) / replyTotal.value : 0);

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    live.value = await api<Live>("/api/v1/reports/today/live");
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "看板加载失败，请重试";
  } finally {
    loading.value = false;
  }
}

onMounted(() => load());
</script>

<style scoped>
.page-card { margin-top: 16px; }
.metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 12px; }
.metric { padding: 16px; font-variant-numeric: tabular-nums; --el-statistic-content-font-size: 30px; }
.chart-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); gap: 16px; }
.bar-row { display: grid; grid-template-columns: minmax(64px, auto) 1fr 48px; gap: 12px; align-items: center; margin: 10px 0; }
.bar-row meter { width: 100%; height: 16px; accent-color: var(--accent); }
.bar-row strong { text-align: right; font-variant-numeric: tabular-nums; }
.reply-bar { display: flex; height: 12px; border-radius: 6px; overflow: hidden; background: #a7b6d0; }
.reply-bar span { background: var(--accent); }
.reply-labels { display: flex; justify-content: space-between; color: var(--text-secondary); }
h3 { margin: 0 0 12px; font-size: 15px; }
</style>
