<template>
  <div>
    <div class="page-head">
      <div>
        <h2>平台录制</h2>
        <p class="desc">
          动态登记平台 → 在测试账号页按提示点选 → 地标试跑 → 发布选择器包。
          只存 CSS，不存脚本；不会自学陌生站点。
        </p>
      </div>
      <el-button @click="reload">刷新</el-button>
    </div>

    <section class="page-card">
      <h3 class="section-title">录制平台配置</h3>
      <p class="hint">这里是动态配置，不是写死下拉。新增后即可对这条配置开始采集。勿用 meituan / douyin。</p>
      <el-form class="add-form" label-width="72px" @submit.prevent="ensurePlatform">
        <el-form-item label="平台码">
          <el-input v-model="platformForm.code" placeholder="如 kuaishou_im" />
        </el-form-item>
        <el-form-item label="名称">
          <el-input v-model="platformForm.name" placeholder="显示名" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" native-type="submit">新增配置</el-button>
        </el-form-item>
      </el-form>

      <el-table :data="recordedPlatforms" empty-text="还没有录制平台，先新增一条配置" size="small">
        <el-table-column prop="code" label="平台码" width="160" />
        <el-table-column prop="name" label="名称" min-width="120" />
        <el-table-column label="来源" width="90">
          <template #default="{ row }">{{ row.source === "recorded" ? "录制" : row.source }}</template>
        </el-table-column>
        <el-table-column label="选择器包" width="100">
          <template #default="{ row }">{{ packCount(row.id) }}</template>
        </el-table-column>
        <el-table-column label="" width="120" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="Boolean(session && session.status === 'capturing')"
              @click="beginForPlatform(row)"
            >
              开始采集
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <section v-if="startTarget" class="page-card">
      <h3 class="section-title">采集参数 · {{ startTarget.name }}（{{ startTarget.code }}）</h3>
      <el-form label-width="100px" style="max-width: 560px">
        <el-form-item label="边端（可选）">
          <div class="chip-row">
            <button
              type="button"
              class="chip"
              :class="{ active: !startForm.worker_id }"
              @click="startForm.worker_id = ''"
            >
              任意在线
            </button>
            <button
              v-for="w in workers"
              :key="w.id"
              type="button"
              class="chip"
              :class="{ active: startForm.worker_id === w.id }"
              @click="startForm.worker_id = w.id"
            >
              {{ w.name }}
            </button>
          </div>
        </el-form-item>
        <el-form-item label="URL 包含">
          <el-input
            v-model="startForm.url_patterns_text"
            placeholder="可选，逗号分隔；留空则首次点击页自动记主机"
          />
        </el-form-item>
        <el-form-item label="跳过可选">
          <el-switch v-model="startForm.skip_optional" />
        </el-form-item>
        <el-form-item>
          <el-button @click="startTarget = null">取消</el-button>
          <el-button type="primary" @click="startSession">确认开始</el-button>
        </el-form-item>
      </el-form>
    </section>

    <section v-if="session" class="page-card">
      <h3 class="section-title">采集进度</h3>
      <p>
        状态：{{ session.status }} · 进度 {{ session.progress.filled }}/{{ session.progress.total }}
        · 必填{{ session.progress.required_done ? "已齐" : "未齐" }}
      </p>
      <el-alert
        v-if="session.instruction"
        type="warning"
        :closable="false"
        :title="session.current_label || session.current_slot || ''"
        :description="`请在 Chrome 客服页点击：${session.instruction}。页面顶部会出现红色「录制中」条。`"
        style="margin-bottom: 12px"
      />
      <el-table :data="slotRows" size="small">
        <el-table-column prop="label" label="槽位" width="140" />
        <el-table-column label="必填" width="70">
          <template #default="{ row }">{{ row.required ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column label="选择器">
          <template #default="{ row }">{{ session.captured[row.key]?.css || "—" }}</template>
        </el-table-column>
      </el-table>
      <div class="actions">
        <el-button :disabled="session.required === true || !session.current_slot" @click="skipSlot">跳过可选</el-button>
        <el-button @click="manualOpen = true">手动填选择器</el-button>
        <el-button type="danger" plain @click="cancelSession">取消录制</el-button>
        <el-button type="primary" :disabled="!session.progress.required_done" @click="finishDraft">生成草稿包</el-button>
      </div>
    </section>

    <section class="page-card">
      <h3 class="section-title">选择器包 · 试跑 · 发布</h3>
      <el-table :data="packs" empty-text="还没有选择器包">
        <el-table-column prop="platform_name" label="平台" width="120" />
        <el-table-column prop="version_no" label="版本" width="70" />
        <el-table-column prop="status" label="状态" width="100" />
        <el-table-column label="试跑">
          <template #default="{ row }">{{ probeText(row.test_report) }}</template>
        </el-table-column>
        <el-table-column label="" width="220" fixed="right">
          <template #default="{ row }">
            <el-button size="small" @click="queueProbe(row.id)">地标试跑</el-button>
            <el-button size="small" type="primary" :disabled="row.status === 'published'" @click="publishPack(row.id)">发布</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <el-dialog v-model="manualOpen" title="手动填写当前槽位选择器" width="480px">
      <el-form label-width="80px">
        <el-form-item label="CSS">
          <el-input v-model="manualCss" type="textarea" :rows="3" placeholder=".session-item" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="manualOpen = false">取消</el-button>
        <el-button type="primary" @click="manualCapture">提交</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";

interface SlotMeta {
  key: string;
  label: string;
  required: boolean;
}

interface SessionRow {
  id: string;
  status: string;
  current_slot: string | null;
  current_label: string | null;
  instruction: string | null;
  required: boolean | null;
  captured: Record<string, { css?: string }>;
  progress: { filled: number; total: number; required_done: boolean };
  pack_id: string | null;
  platform_id?: string;
}

interface PackRow {
  id: string;
  platform_id?: string;
  platform_name: string | null;
  version_no: number;
  status: string;
  test_report: { status?: string; ok?: boolean } | null;
}

interface PlatformOpt {
  id: string;
  code: string;
  name: string;
  source?: string;
}

const slots = ref<SlotMeta[]>([]);
const session = ref<SessionRow | null>(null);
const packs = ref<PackRow[]>([]);
const workers = ref<{ id: string; name: string }[]>([]);
const recordedPlatforms = ref<PlatformOpt[]>([]);
const startTarget = ref<PlatformOpt | null>(null);
const platformForm = reactive({ code: "", name: "" });
const startForm = reactive({ worker_id: "", url_patterns_text: "", skip_optional: false });
const manualOpen = ref(false);
const manualCss = ref("");
let timer = 0;

const slotRows = computed(() => slots.value);

function packCount(platformId: string): number {
  return packs.value.filter((item) => item.platform_id === platformId).length;
}

function beginForPlatform(row: PlatformOpt): void {
  startTarget.value = row;
  startForm.worker_id = "";
  startForm.url_patterns_text = "";
  startForm.skip_optional = false;
}

async function reload(): Promise<void> {
  const [slotData, packData, workerData, sessionData, platformData] = await Promise.all([
    api<{ items: SlotMeta[] }>("/api/v1/recording/slots"),
    api<{ items: PackRow[] }>("/api/v1/recording/packs"),
    api<{ items: { id: string; name: string }[] }>("/api/v1/rpa/workers"),
    api<{ items: SessionRow[] }>("/api/v1/recording/sessions"),
    api<{ items: (PlatformOpt & { source: string })[] }>("/api/v1/recording/platforms"),
  ]);
  slots.value = slotData.items;
  packs.value = packData.items;
  workers.value = workerData.items;
  if (sessionData.items[0]) session.value = sessionData.items[0];
  else if (session.value && session.value.status !== "capturing") session.value = null;
  recordedPlatforms.value = platformData.items.filter(
    (item) => item.source === "recorded" || !["meituan", "douyin"].includes(item.code),
  );
}

async function ensurePlatform(): Promise<void> {
  try {
    const row = await api<PlatformOpt>("/api/v1/recording/platforms", {
      method: "POST",
      body: JSON.stringify(platformForm),
    });
    recordedPlatforms.value = [...recordedPlatforms.value.filter((p) => p.id !== row.id), { ...row, source: "recorded" }];
    platformForm.code = "";
    platformForm.name = "";
    beginForPlatform(row);
    ElMessage.success("已写入配置");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

async function startSession(): Promise<void> {
  if (!startTarget.value) return;
  try {
    const url_patterns = startForm.url_patterns_text
      .split(/[,，\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 10);
    session.value = await api<SessionRow>("/api/v1/recording/sessions", {
      method: "POST",
      body: JSON.stringify({
        platform_id: startTarget.value.id,
        worker_id: startForm.worker_id || undefined,
        url_patterns: url_patterns.length ? url_patterns : undefined,
        skip_optional: startForm.skip_optional,
      }),
    });
    startTarget.value = null;
    ElMessage.success("已开始：请到 Chrome 按红条提示点击");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "启动失败");
  }
}

async function refreshSession(): Promise<void> {
  if (!session.value) return;
  try {
    session.value = await api<SessionRow>(`/api/v1/recording/sessions/${session.value.id}`);
  } catch {
    // ignore transient
  }
}

async function skipSlot(): Promise<void> {
  if (!session.value) return;
  try {
    session.value = await api<SessionRow>(`/api/v1/recording/sessions/${session.value.id}/skip`, {
      method: "POST",
      body: "{}",
    });
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "跳过失败");
  }
}

async function cancelSession(): Promise<void> {
  if (!session.value) return;
  try {
    await api(`/api/v1/recording/sessions/${session.value.id}/cancel`, { method: "POST", body: "{}" });
    session.value = null;
    ElMessage.success("已取消");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "取消失败");
  }
}

async function finishDraft(): Promise<void> {
  if (!session.value) return;
  try {
    await api(`/api/v1/recording/sessions/${session.value.id}/finish`, { method: "POST", body: "{}" });
    ElMessage.success("已生成草稿包");
    await reload();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "生成失败");
  }
}

async function manualCapture(): Promise<void> {
  if (!session.value?.current_slot) return;
  try {
    session.value = await api<SessionRow>(`/api/v1/recording/sessions/${session.value.id}/capture`, {
      method: "POST",
      body: JSON.stringify({ slot_key: session.value.current_slot, css: manualCss.value }),
    });
    manualOpen.value = false;
    manualCss.value = "";
    ElMessage.success("已写入");
    await reload();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "提交失败");
  }
}

async function queueProbe(id: string): Promise<void> {
  try {
    await api(`/api/v1/recording/packs/${id}/probe`, { method: "POST", body: "{}" });
    ElMessage.success("已排队：边端下一轮心跳会试跑");
    await reload();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "排队失败");
  }
}

async function publishPack(id: string): Promise<void> {
  try {
    await api(`/api/v1/recording/packs/${id}/publish`, { method: "POST", body: "{}" });
    ElMessage.success("已发布");
    await reload();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发布失败");
  }
}

function probeText(report: PackRow["test_report"]): string {
  if (!report) return "未试跑";
  if (report.status === "queued") return "排队中";
  if (report.ok) return "通过";
  if (report.status === "done") return "未通过";
  return report.status || "—";
}

onMounted(() => {
  void reload();
  timer = window.setInterval(() => {
    void refreshSession();
    void reload();
  }, 5000);
});
onUnmounted(() => window.clearInterval(timer));
</script>

<style scoped>
.section-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}
.page-card + .page-card {
  margin-top: 16px;
}
.hint {
  margin: 0 0 12px;
  color: #667085;
  font-size: 13px;
}
.add-form {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px 12px;
  align-items: start;
  margin-bottom: 16px;
  max-width: 720px;
}
.add-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.actions {
  margin-top: 12px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  border: 1px solid var(--border, #d0d5dd);
  background: #fff;
  border-radius: 8px;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 13px;
}
.chip.active {
  border-color: var(--el-color-primary, #409eff);
  color: var(--el-color-primary, #409eff);
  background: var(--el-color-primary-light-9, #ecf5ff);
}
</style>
