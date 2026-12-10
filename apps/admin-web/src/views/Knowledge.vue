<template>
  <div class="knowledge">
    <div class="page-head">
      <div>
        <h2>知识库</h2>
        <p class="desc">草稿不会被检索。发布后才参与混合检索。Word / PDF / 图片 OCR 尚未接入，当前支持 CSV、TXT、Markdown。</p>
      </div>
      <div class="actions">
        <el-input v-model="query" clearable placeholder="检索已发布正文" style="width: 240px" @keyup.enter="search" />
        <el-button @click="search">检索</el-button>
        <el-button v-if="canWrite" type="primary" @click="uploader = true">上传文件</el-button>
        <el-button @click="runGolden">跑样例黄金题</el-button>
      </div>
    </div>

    <section class="page-card page-section" style="margin-top: 0">
      <h3>检索结果</h3>
      <el-table v-if="hits.length" :data="hits" empty-text="没有命中" max-height="240">
        <el-table-column prop="body" label="已发布片段" />
        <el-table-column prop="score" label="匹配" width="90" />
      </el-table>
      <p v-else class="muted">还没有检索结果</p>
    </section>

    <section class="page-card page-section">
      <div class="section-head">
        <h3>文档</h3>
        <span class="muted">{{ visibleDocuments.length }} / {{ rows.length }} 篇</span>
      </div>
      <div class="panel-toolbar">
        <el-input v-model="documentQuery" aria-label="搜索文档标题" placeholder="搜索文档标题" clearable />
        <el-select v-model="documentCategory" aria-label="文档分类" placeholder="全部分类" clearable>
          <el-option v-for="category in filterCategories" :key="category" :label="category" :value="category" />
        </el-select>
        <el-select v-model="documentStatus" aria-label="发布状态" placeholder="全部状态" clearable>
          <el-option label="草稿" value="draft" />
          <el-option label="已发布" value="published" />
        </el-select>
      </div>
      <el-table :data="visibleDocuments" empty-text="没有匹配的文档" max-height="520">
        <el-table-column prop="title" label="标题" min-width="180" />
        <el-table-column prop="category" label="类别" width="140" />
        <el-table-column label="状态" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="row.version_status === 'published' ? 'success' : 'info'" effect="plain">
              {{ statusLabel(row.version_status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="" width="200" fixed="right">
          <template #default="{ row }">
            <el-button v-if="canWrite && row.version_status === 'draft'" link @click="openEditor(row.id)">编辑</el-button>
            <el-button v-if="canPublish && row.version_status === 'draft'" link type="primary" @click="publish(row.id)">发布</el-button>
            <el-button v-if="canPublish && row.version_status === 'published'" link type="danger" @click="unpublish(row.id)">下线</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <section class="page-card page-section">
      <div class="section-head">
        <h3>未命中 <span class="sub">{{ missDate }}</span></h3>
        <div class="inline">
          <el-date-picker v-model="missDate" type="date" value-format="YYYY-MM-DD" />
          <el-button @click="loadMisses">刷新</el-button>
        </div>
      </div>
      <el-table :data="misses" empty-text="这一天没有未命中记录" max-height="260">
        <el-table-column prop="query" label="问句" />
        <el-table-column prop="count" label="次数" width="90" />
        <el-table-column prop="last_at" label="最近一次" width="200">
          <template #default="{ row }">{{ formatTime(row.last_at) }}</template>
        </el-table-column>
      </el-table>
    </section>

    <section v-if="golden" class="page-card page-section">
      <h3>黄金题样例 <span class="sub">通过 {{ golden.passed }}/{{ golden.total }}</span></h3>
      <p class="muted">{{ golden.note }}</p>
      <el-table :data="golden.items" empty-text="没有样例题" max-height="280">
        <el-table-column prop="id" label="编号" width="120" />
        <el-table-column prop="question" label="问题" />
        <el-table-column label="预期命中" width="100">
          <template #default="{ row }">{{ row.expect_hit ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column label="结果" width="90">
          <template #default="{ row }">{{ row.passed ? "通过" : "失败" }}</template>
        </el-table-column>
        <el-table-column prop="detail" label="说明" />
      </el-table>
    </section>

    <el-dialog v-model="uploader" title="上传知识草稿" width="680px" destroy-on-close>
      <el-tabs v-model="uploadTab">
        <el-tab-pane label="选择文件" name="file">
          <el-upload
            drag
            :auto-upload="false"
            :show-file-list="true"
            :limit="1"
            accept=".csv,.txt,.md,.markdown,text/csv,text/plain,text/markdown"
            :on-change="onFileChange"
            :on-remove="clearFile"
          >
            <div class="upload-tip">
              <strong>拖拽文件到此处，或点击选择</strong>
              <p>TXT / Markdown 直接入库：文件名当标题，正文自动读取，类别默认「未分类」。CSV 可一次多篇。发布后才会切分并 embedding。PDF、Word 暂不支持。</p>
            </div>
          </el-upload>
          <p v-if="fileKind === 'text'" class="muted">将写入草稿「{{ textTitle || "（无标题）" }}」，无需再填标题或正文。</p>
        </el-tab-pane>
        <el-tab-pane label="粘贴文字" name="paste">
          <el-form label-position="top" class="text-form">
            <el-form-item label="标题（可空，空则用正文首行）">
              <el-input v-model="pasteTitle" maxlength="120" placeholder="例如：上门取送话术" />
            </el-form-item>
            <el-form-item label="正文">
              <el-input
                v-model="pasteBody"
                type="textarea"
                :rows="12"
                placeholder="直接粘贴培训话术、制度说明等纯文字，不必做成 CSV。"
              />
            </el-form-item>
          </el-form>
        </el-tab-pane>
        <el-tab-pane label="批量 CSV" name="csv">
          <p class="muted">一次多篇时用。表头：标题,正文（类别可省略）。日常粘贴话术请用「粘贴文字」。</p>
          <el-input v-model="csv" type="textarea" :rows="8" placeholder="标题,正文" />
        </el-tab-pane>
      </el-tabs>
      <el-table v-if="importErrors.length" :data="importErrors" class="error-table">
        <el-table-column prop="row" label="行" width="80" />
        <el-table-column prop="title" label="标题" width="160" />
        <el-table-column prop="message" label="原因" />
      </el-table>
      <template #footer>
        <el-button @click="uploader = false">关闭</el-button>
        <el-button type="primary" :loading="uploading" @click="submitUpload">写入草稿</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editorOpen" title="编辑知识草稿" width="720px" destroy-on-close>
      <el-form label-position="top">
        <el-form-item label="标题">
          <el-input v-model="editForm.title" maxlength="120" />
        </el-form-item>
        <el-form-item label="类别（可选）">
          <el-select v-model="editForm.category" style="width: 100%" clearable placeholder="未分类">
            <el-option v-for="item in categories" :key="item" :label="item" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item label="正文">
          <el-input v-model="editForm.body" type="textarea" :rows="12" />
        </el-form-item>
      </el-form>
      <p class="muted">一般上传文件即可。这里只在需要改草稿时用；保存不会自动发布。</p>
      <template #footer>
        <el-button @click="editorOpen = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveDraft">保存草稿</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { UploadFile } from "element-plus";
import { ElMessage, ElMessageBox } from "element-plus";
import { api } from "../api";
import { publishStatusLabel as statusLabel } from "../labels";
import { useSession } from "../session";

interface KnowledgeRow {
  id: string;
  title: string;
  category: string;
  version_status: string;
  published_at: string | null;
}

interface GoldenReport {
  total: number;
  passed: number;
  note: string;
  items: Array<{ id: string; question: string; expect_hit: boolean; passed: boolean; detail: string }>;
}

const categories = ["未分类", "服务范围", "价格", "时效", "洗涤与护理", "团购使用规则", "取送流程", "售后原则", "投诉升级", "话术"];

const session = useSession();
const canWrite = computed(() => session.permissions.includes("knowledge.write"));
const canPublish = computed(() => session.permissions.includes("knowledge.publish"));
const rows = ref<KnowledgeRow[]>([]);
const documentQuery = ref("");
const documentCategory = ref("");
const documentStatus = ref("");
const filterCategories = computed(() => [...new Set(rows.value.map((row) => row.category))]);
const visibleDocuments = computed(() => {
  const query = documentQuery.value.trim().toLowerCase();
  return rows.value.filter((row) =>
    row.title.toLowerCase().includes(query) &&
    (!documentCategory.value || row.category === documentCategory.value) &&
    (!documentStatus.value || row.version_status === documentStatus.value),
  );
});
const hits = ref<{ body: string; score: number }[]>([]);
const query = ref("");
const uploader = ref(false);
const uploadTab = ref("file");
const csv = ref("标题,正文\n");
const pasteTitle = ref("");
const pasteBody = ref("");
const importErrors = ref<{ row: number; title: string; message: string }[]>([]);
const missDate = ref(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
const misses = ref<{ query: string; count: number; last_at: string }[]>([]);
const golden = ref<GoldenReport | null>(null);
const uploading = ref(false);
const selectedFile = ref<File | null>(null);
const fileKind = ref<"csv" | "text" | null>(null);
const textTitle = ref("");
const textBody = ref("");
const editorOpen = ref(false);
const saving = ref(false);
const editingId = ref("");
const editForm = ref({ title: "", category: "未分类", body: "" });

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function clearFile(): void {
  selectedFile.value = null;
  fileKind.value = null;
  textBody.value = "";
}

async function onFileChange(file: UploadFile): Promise<void> {
  const raw = file.raw;
  if (!raw) return;
  const name = raw.name.toLowerCase();
  if (!/\.(csv|txt|md|markdown)$/.test(name)) {
    ElMessage.error("只支持 CSV、TXT、Markdown。PDF / Word / 图片请先转成文本。");
    clearFile();
    return;
  }
  const content = await raw.text();
  selectedFile.value = raw;
  if (name.endsWith(".csv")) {
    fileKind.value = "csv";
    csv.value = content;
    uploadTab.value = "file";
    return;
  }
  fileKind.value = "text";
  textBody.value = content;
  textTitle.value = raw.name.replace(/\.(txt|md|markdown)$/i, "");
}

async function load(): Promise<void> {
  rows.value = (await api<{ items: KnowledgeRow[] }>("/api/v1/knowledge/documents")).items;
}

async function loadMisses(): Promise<void> {
  if (!missDate.value) return;
  misses.value = (await api<{ items: { query: string; count: number; last_at: string }[] }>(`/api/v1/knowledge/misses?date=${missDate.value}`)).items;
}

async function search(): Promise<void> {
  hits.value = (await api<{ items: { body: string; score: number }[] }>(`/api/v1/knowledge/search?q=${encodeURIComponent(query.value)}`)).items;
  if (hits.value.length === 0) ElMessage.info("已发布的正文里没有这段");
  await loadMisses();
}

async function publish(id: string): Promise<void> {
  await api(`/api/v1/knowledge/documents/${id}/publish`, { method: "POST" });
  ElMessage.success("已发布，现在可以被检索");
  await load();
}

async function openEditor(id: string): Promise<void> {
  try {
    const detail = await api<{ title: string; category: string; body: string; version_status: string }>(
      `/api/v1/knowledge/documents/${id}`,
    );
    if (detail.version_status !== "draft") {
      ElMessage.error("只有草稿可以编辑，已发布的请先下线");
      return;
    }
    editingId.value = id;
    editForm.value = { title: detail.title, category: detail.category, body: detail.body };
    editorOpen.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "读取失败");
  }
}

async function saveDraft(): Promise<void> {
  if (!editingId.value) return;
  saving.value = true;
  try {
    await api(`/api/v1/knowledge/documents/${editingId.value}`, {
      method: "PATCH",
      body: JSON.stringify(editForm.value),
    });
    ElMessage.success("草稿已保存");
    editorOpen.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  } finally {
    saving.value = false;
  }
}

async function unpublish(id: string): Promise<void> {
  try {
    await ElMessageBox.confirm("下线后立刻不能被检索，并会生成下一版草稿供修改。", "下线知识", {
      type: "warning",
      confirmButtonText: "下线",
      cancelButtonText: "取消",
    });
    await api(`/api/v1/knowledge/documents/${id}/unpublish`, { method: "POST", body: "{}" });
    ElMessage.success("已下线，并生成了新草稿");
    await load();
  } catch (error) {
    if (error === "cancel" || error === "close") return;
    ElMessage.error(error instanceof Error ? error.message : "下线失败");
  }
}

async function importCsvText(text: string): Promise<void> {
  const result = await api<{ created: { title: string }[]; errors: { row: number; title: string; message: string }[] }>(
    "/api/v1/knowledge/documents/import",
    { method: "POST", body: JSON.stringify({ csv: text }) },
  );
  importErrors.value = result.errors;
  ElMessage.success(`写入 ${result.created.length} 篇草稿，失败 ${result.errors.length} 行`);
}

/** 粘贴正文：标题可空，取首行非空文字当标题。 */
function titleFromPaste(title: string, body: string): string {
  const named = title.trim();
  if (named) return named.slice(0, 120);
  const first = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (first) return first.slice(0, 120);
  return `粘贴文稿 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
}

async function createTextDraft(title: string, body: string, sourceFilename?: string): Promise<void> {
  await api("/api/v1/knowledge/documents", {
    method: "POST",
    body: JSON.stringify({
      title: titleFromPaste(title, body),
      body,
      source_filename: sourceFilename,
    }),
  });
}

async function submitUpload(): Promise<void> {
  uploading.value = true;
  importErrors.value = [];
  try {
    if (uploadTab.value === "paste") {
      if (!pasteBody.value.trim()) {
        ElMessage.error("请粘贴正文");
        return;
      }
      await createTextDraft(pasteTitle.value, pasteBody.value, "paste.txt");
      ElMessage.success("已写入 1 篇草稿（发布后才可检索）");
      pasteTitle.value = "";
      pasteBody.value = "";
    } else if (uploadTab.value === "csv" || fileKind.value === "csv") {
      await importCsvText(csv.value);
    } else if (fileKind.value === "text") {
      if (!textBody.value.trim()) {
        ElMessage.error("文件没有可读正文");
        return;
      }
      await createTextDraft(textTitle.value, textBody.value, selectedFile.value?.name);
      ElMessage.success("已写入 1 篇草稿（发布后才可检索）");
    } else {
      ElMessage.error("请先选择文件，或切换到「粘贴文字」");
      return;
    }
    uploader.value = false;
    clearFile();
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "上传失败");
  } finally {
    uploading.value = false;
  }
}

async function runGolden(): Promise<void> {
  try {
    golden.value = await api<GoldenReport>("/api/v1/knowledge/golden/run", { method: "POST" });
    ElMessage.success(`样例题通过 ${golden.value.passed}/${golden.value.total}`);
    await loadMisses();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "黄金题失败");
  }
}

onMounted(async () => {
  await load();
  await loadMisses();
});
watch(missDate, () => {
  if (missDate.value) void loadMisses();
});
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: flex-end; }
.section-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
.section-head h3 { margin: 0; }
.inline { display: flex; gap: 8px; align-items: center; }
.upload-tip { padding: 12px; text-align: center; }
.upload-tip p { margin: 8px 0 0; color: var(--text-secondary); font-size: 13px; }
.text-form { margin-top: 16px; }
.error-table { margin-top: 12px; }
</style>
