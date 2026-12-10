<template>
  <div>
    <div class="page-head">
      <div>
        <h2>日报</h2>
        <p class="desc">按上海日期查看平台接待、门店归属和客服工作量。</p>
      </div>
      <div class="actions">
        <el-date-picker v-model="day" type="date" value-format="YYYY-MM-DD" />
        <el-button v-if="session.permissions.includes('report.export')" :disabled="!day" @click="exportCsv">导出 CSV</el-button>
        <el-button v-if="session.permissions.includes('report.rebuild')" :disabled="!day" @click="rebuild">重算</el-button>
      </div>
    </div>
    <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" />
    <el-skeleton v-if="loading" :rows="4" animated />
    <template v-else-if="!loadError && day">
    <section class="page-card">
      <div class="panel-toolbar">
        <el-select v-model="dimension" aria-label="报表维度">
          <el-option label="全部维度" value="all" />
          <el-option label="平台" value="platform" />
          <el-option label="门店" value="store" />
          <el-option label="客服" value="agent" />
          <el-option label="影子对照" value="shadow" />
        </el-select>
      </div>
      <p v-if="comment" class="comment">评论：{{ comment }}</p>
      <p v-else class="muted">这一天还没有日报评论。</p>
    </section>

    <section v-if="dimension === 'all' || dimension === 'platform'" class="page-card page-section">
    <h3>平台</h3>
    <el-table :data="rows" empty-text="这一天没有业务事件">
      <el-table-column prop="platform" label="平台" width="120" />
      <el-table-column prop="consult_customers" label="正式咨询人数" width="140" />
      <el-table-column prop="unconfirmed_consults" label="未确认身份" width="120" />
      <el-table-column prop="inbound_messages" label="入站条数" width="110" />
      <el-table-column prop="conversations_created" label="新建会话" width="110" />
      <el-table-column prop="takeover_customers" label="转人工人数" width="120" />
      <el-table-column prop="handover_rate" label="转人工率" width="110" />
      <el-table-column prop="avg_first_response_seconds" label="平均首次响应秒" width="140" />
      <el-table-column prop="ai_replies" label="AI 回复" width="100" />
      <el-table-column prop="human_replies" label="人工回复" width="100" />
      <el-table-column prop="knowledge_hit_rate" label="知识命中率" width="120" />
    </el-table>
    </section>

    <section v-if="dimension === 'all' || dimension === 'store'" class="page-card page-section">
    <h3>门店 <span class="sub">覆盖率 {{ coverageText }}</span></h3>
    <el-table :data="storeRows" empty-text="这一天没有可归属门店的事件">
      <el-table-column prop="store_name" label="门店" width="160" />
      <el-table-column prop="consult_customers" label="咨询人数" width="110" />
      <el-table-column prop="conversations" label="会话数" width="100" />
      <el-table-column prop="inbound_messages" label="消息数" width="100" />
      <el-table-column prop="ai_served_customers" label="AI 接待" width="100" />
      <el-table-column prop="human_served_customers" label="人工介入" width="100" />
      <el-table-column prop="complaint_customers" label="投诉" width="90" />
      <el-table-column prop="order_consult_customers" label="订单咨询" width="100" />
    </el-table>
    </section>

    <section v-if="dimension === 'all' || dimension === 'agent'" class="page-card page-section">
    <h3>客服</h3>
    <el-table :data="agentRows" empty-text="这一天没有客服认领或成功人工回复">
      <el-table-column prop="agent_name" label="客服" width="160" />
      <el-table-column prop="served_customers" label="接待人数" width="110" />
      <el-table-column prop="served_conversations" label="接待会话" width="110" />
      <el-table-column prop="reply_messages" label="回复消息" width="110" />
      <el-table-column prop="takeover_claims" label="接管量" width="100" />
      <el-table-column prop="complaint_handled" label="投诉处理" width="100" />
      <el-table-column prop="timeout_sessions" label="超时会话" width="100" />
      <el-table-column prop="work_hours" label="在线工时" width="110" />
      <el-table-column prop="avg_first_response_seconds" label="平均首次响应秒" width="140" />
    </el-table>
    </section>

    <section v-if="dimension === 'all' || dimension === 'shadow'" class="page-card page-section">
    <h3>影子对照 <span class="sub">只统计会不会采用，不会因此打开自动发送</span></h3>
    <p class="muted">已对照 {{ shadow.reviewed }} 条，待对照 {{ shadow.pending }} 条。采用率 {{ shadowRate }}。标记为会自动发送 {{ shadow.would_auto_send_marked }} 条。</p>
    </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface Counts {
  consult_customers: number;
  unconfirmed_consults: number;
  conversations_created: number;
  inbound_messages: number;
  takeover_customers: number;
  handover_rate: number | null;
  avg_first_response_seconds: number | null;
  ai_replies: number;
  human_replies: number;
  knowledge_hits: number;
  knowledge_searches: number;
  knowledge_hit_rate: number | null;
}

interface StoreCounts {
  consult_customers: number;
  conversations: number;
  inbound_messages: number;
  ai_served_customers: number;
  human_served_customers: number;
  complaint_customers: number;
  order_consult_customers: number;
}

interface AgentCounts {
  served_customers: number;
  served_conversations: number;
  reply_messages: number;
  takeover_claims: number;
  avg_first_response_seconds: number | null;
  complaint_handled: number;
  timeout_sessions: number;
  work_seconds: number;
}

interface Daily {
  date: string;
  total: Counts;
  platforms: { platform_code: string; counts: Counts }[];
  stores: {
    coverage: number | null;
    unattributed: StoreCounts;
    items: { store_id: string; store_name: string; counts: StoreCounts }[];
  };
  agents: {
    items: { agent_user_id: string; agent_name: string; counts: AgentCounts }[];
  };
  comment: { body: string; model_name: string | null; participates_in_metrics: boolean } | null;
}

const session = useSession();
const day = ref(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
const rows = ref<Array<Record<string, string | number>>>([]);
const storeRows = ref<Array<{ store_name: string } & StoreCounts>>([]);
const agentRows = ref<Array<Record<string, string | number>>>([]);
const coverage = ref<number | null>(null);
const coverageText = computed(() => (coverage.value === null ? "—" : `${Math.round(coverage.value * 1000) / 10}%`));
const shadow = ref({ reviewed: 0, pending: 0, adopted_rate: null as number | null, would_auto_send_marked: 0 });
const shadowRate = computed(() => (shadow.value.adopted_rate === null ? "—" : `${Math.round(shadow.value.adopted_rate * 1000) / 10}%`));
const comment = ref("");
const dimension = ref("all");
const loading = ref(true);
const loadError = ref("");
let latestRequest = 0;

async function exportCsv(): Promise<void> {
  if (!session.permissions.includes("report.export")) {
    ElMessage.error("没有导出权限");
    return;
  }
  try {
    const created = await api<{ id: string }>("/api/v1/reports/exports", {
      method: "POST",
      body: JSON.stringify({ date: day.value, format: "csv" }),
    });
    const file = await api<{ file_name: string; content: string }>(`/api/v1/reports/exports/${created.id}/content`);
    const blob = new Blob([file.content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.file_name || `daily-${day.value}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  }
}

async function rebuild(): Promise<void> {
  if (!session.permissions.includes("report.rebuild")) {
    ElMessage.error("没有重算权限");
    return;
  }
  try {
    await api("/api/v1/reports/rebuilds", { method: "POST", body: JSON.stringify({ date: day.value }) });
    ElMessage.success("已按事件重放");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "重算失败");
  }
}

function rate(value: number | null): string {
  if (value === null) return "—";
  return `${Math.round(value * 1000) / 10}%`;
}

function seconds(value: number | null): string {
  if (value === null) return "—";
  return String(value);
}

function workHours(secondsValue: number): string {
  if (!secondsValue) return "0";
  return `${Math.round((secondsValue / 3600) * 10) / 10}h`;
}

function line(platform: string, counts: Counts) {
  return {
    platform,
    ...counts,
    handover_rate: rate(counts.handover_rate),
    avg_first_response_seconds: seconds(counts.avg_first_response_seconds),
    knowledge_hit_rate: rate(counts.knowledge_hit_rate),
  };
}

const platformName: Record<string, string> = { meituan: "美团", douyin: "抖音", unknown: "未知平台" };

async function load(): Promise<void> {
  const request = ++latestRequest;
  loading.value = Boolean(day.value);
  loadError.value = "";
  if (!day.value) return;
  try {
  const [report, shadowReport] = await Promise.all([
    api<Daily>(`/api/v1/reports/daily?date=${day.value}`),
    api<{ reviewed: number; pending: number; adopted_rate: number | null; would_auto_send_marked: number }>("/api/v1/reports/shadow"),
  ]);
  if (request !== latestRequest) return;
  rows.value = [line("合计", report.total), ...report.platforms.map((item) => line(platformName[item.platform_code] ?? item.platform_code, item.counts))];
  coverage.value = report.stores.coverage;
  storeRows.value = [
    ...report.stores.items.map((item) => ({ store_name: item.store_name, ...item.counts })),
    { store_name: "未归属", ...report.stores.unattributed },
  ];
  agentRows.value = report.agents.items.map((item) => ({
    agent_name: item.agent_name,
    ...item.counts,
    work_hours: workHours(item.counts.work_seconds ?? 0),
    avg_first_response_seconds: seconds(item.counts.avg_first_response_seconds),
  })) as Array<Record<string, string | number>>;
  shadow.value = shadowReport;
  comment.value = report.comment?.body ?? "";
  } catch (cause) {
    if (request === latestRequest) loadError.value = cause instanceof Error ? cause.message : "日报加载失败";
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

onMounted(load);
watch(day, load);
</script>

<style scoped>
.actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.comment { margin: 0; background: var(--bg-muted); padding: 10px 12px; border-radius: 8px; }
h3 { margin: 0 0 12px; font-size: 15px; }
.sub { margin-left: 8px; color: var(--text-secondary); font-weight: normal; font-size: 12px; }
</style>

