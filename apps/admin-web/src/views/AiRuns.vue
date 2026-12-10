<template>
  <div>
    <div class="page-head">
      <div>
        <h2>AI 运行</h2>
        <p class="desc">建议与转人工记录。耗时指本轮 AI suggest（规划/知识/生成），不含边端巡检与平台点发送。</p>
      </div>
      <div class="actions">
        <el-select v-model="status" clearable placeholder="状态" style="width: 140px" @change="load">
          <el-option label="建议" value="suggestion" />
          <el-option label="转人工" value="handover" />
          <el-option label="跳过" value="skipped" />
        </el-select>
        <el-button @click="load">刷新</el-button>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="没有运行记录" @row-click="open">
      <el-table-column prop="created_at" label="时间" width="180">
        <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">{{ aiRunStatusLabel(row.status) }}</template>
      </el-table-column>
      <el-table-column label="原因" min-width="160">
        <template #default="{ row }">
          <div>{{ aiRunReasonLabel(row.reason) }}</div>
          <div v-if="aiRunReasonLabel(row.reason) !== row.reason" class="code-hint">{{ row.reason }}</div>
        </template>
      </el-table-column>
      <el-table-column prop="model_name" label="模型" width="160" />
      <el-table-column label="耗时" width="100">
        <template #default="{ row }">{{ durationText(row.duration_ms) }}</template>
      </el-table-column>
      <el-table-column label="Token" width="120">
        <template #default="{ row }">{{ tokenText(row) }}</template>
      </el-table-column>
      <el-table-column label="影子" width="100">
        <template #default="{ row }">{{ row.would_auto_send ? "会发" : "不会" }}</template>
      </el-table-column>
      <el-table-column prop="conversation_id" label="会话" />
    </el-table>
    </section>

    <el-drawer v-model="drawer" title="运行详情" size="420px">
      <template v-if="detail">
        <p><strong>状态</strong> {{ aiRunStatusLabel(detail.status) }} / {{ aiRunReasonLabel(detail.reason) }}
          <span class="code-hint">（{{ detail.status }} / {{ detail.reason }}）</span>
        </p>
        <p><strong>模型</strong> {{ detail.model_name || "—" }}</p>
        <p><strong>耗时</strong> {{ durationText(detail.duration_ms) }}</p>
        <p v-if="timingLines(detail.timing).length" class="timing">
          <strong>分阶段</strong>
          <span v-for="line in timingLines(detail.timing)" :key="line" class="timing-line">{{ line }}</span>
        </p>
        <p><strong>Token</strong> {{ detail.prompt_tokens ?? "—" }} / {{ detail.completion_tokens ?? "—" }}</p>
        <p><strong>审核</strong> {{ JSON.stringify(detail.guard_result ?? {}) }}</p>
        <p><strong>引用片段</strong> {{ (detail.cited_chunk_ids || []).length }}</p>
        <p class="body">{{ detail.suggestion_text || "无草稿" }}</p>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";
import { aiRunReasonLabel, aiRunStatusLabel } from "../labels";

interface SuggestTiming {
  vision_ms?: number;
  planner_ms?: number;
  knowledge_ms?: number;
  generator_ms?: number;
  order_ms?: number;
  total_ms?: number;
}

interface RunRow {
  id: string;
  conversation_id: string;
  status: string;
  reason: string;
  model_name: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  duration_ms: number | null;
  timing?: SuggestTiming | null;
  would_auto_send: boolean;
  created_at: string;
}

interface RunDetail extends RunRow {
  suggestion_text: string | null;
  guard_result: unknown;
  cited_chunk_ids: string[];
}

const status = ref("");
const rows = ref<RunRow[]>([]);
const drawer = ref(false);
const detail = ref<RunDetail | null>(null);

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function durationText(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms >= 10_000 ? 1 : 2)}s`;
}

function timingLines(timing: SuggestTiming | null | undefined): string[] {
  if (!timing || typeof timing !== "object") return [];
  const labels: { key: keyof SuggestTiming; label: string }[] = [
    { key: "vision_ms", label: "识图" },
    { key: "planner_ms", label: "规划" },
    { key: "knowledge_ms", label: "知识" },
    { key: "order_ms", label: "查单" },
    { key: "generator_ms", label: "生成" },
    { key: "total_ms", label: "合计" },
  ];
  return labels
    .filter((item) => typeof timing[item.key] === "number")
    .map((item) => `${item.label} ${durationText(timing[item.key] as number)}`);
}

function tokenText(row: RunRow): string {
  if (row.prompt_tokens == null && row.completion_tokens == null) return "—";
  return `${row.prompt_tokens ?? "—"}/${row.completion_tokens ?? "—"}`;
}

async function load(): Promise<void> {
  const query = status.value ? `?status=${encodeURIComponent(status.value)}` : "";
  rows.value = (await api<{ items: RunRow[] }>(`/api/v1/ai/runs${query}`)).items;
}

async function open(row: RunRow): Promise<void> {
  detail.value = await api<RunDetail>(`/api/v1/ai/runs/${row.id}`);
  drawer.value = true;
}

onMounted(() => load());
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.body { white-space: pre-wrap; background: var(--bg-muted); padding: 12px; border-radius: 8px; }
.code-hint { font-size: 12px; color: var(--el-text-color-secondary); }
.timing { display: flex; flex-direction: column; gap: 4px; }
.timing-line { font-size: 13px; color: var(--el-text-color-regular); }
</style>

