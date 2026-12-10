<template>
  <div>
    <div class="page-head">
      <div>
        <h2>提示词</h2>
        <p class="desc">按用途管理提示词草稿和已发布版本。</p>
      </div>
      <div class="actions">
        <el-select v-model="purpose" style="width: 220px" @change="load">
          <el-option label="全部用途" value="" />
          <el-option label="规划 / planner" value="planner" />
          <el-option label="生成 / generator" value="generator" />
          <el-option label="摘要 / summary" value="summary" />
          <el-option label="日报评论 / daily_report_comment" value="daily_report_comment" />
        </el-select>
        <el-button v-if="canWrite" type="primary" @click="editor = true">新建草稿</el-button>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="还没有 Prompt">
      <el-table-column label="用途" width="180">
        <template #default="{ row }">{{ purposeLabel(row.purpose) }}</template>
      </el-table-column>
      <el-table-column prop="version_no" label="版本" width="80" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'published' ? 'success' : 'info'" effect="plain">{{ publishStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="body_preview" label="正文预览" min-width="220" show-overflow-tooltip />
      <el-table-column label="操作" width="100">
        <template #default="{ row }">
          <el-button v-if="canPublish && row.status === 'draft'" link @click="publish(row.id)">发布</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>

    <el-dialog v-model="editor" title="新建提示词草稿" width="min(720px, 94vw)">
      <el-select v-model="draftPurpose" style="width: 100%; margin-bottom: 8px">
        <el-option label="生成 / generator" value="generator" />
        <el-option label="规划 / planner" value="planner" />
        <el-option label="摘要 / summary" value="summary" />
        <el-option label="日报评论 / daily_report_comment" value="daily_report_comment" />
      </el-select>
      <el-input v-model="draftBody" type="textarea" :rows="12" placeholder="系统提示正文" />
      <template #footer>
        <el-button @click="editor = false">关闭</el-button>
        <el-button type="primary" @click="createDraft">保存草稿</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { publishStatusLabel, purposeLabel } from "../labels";
import { useSession } from "../session";

interface PromptRow {
  id: string;
  purpose: string;
  version_no: number;
  status: string;
  body_preview: string;
}

const session = useSession();
const canWrite = computed(() => session.permissions.includes("prompt.write"));
const canPublish = computed(() => session.permissions.includes("prompt.publish"));
const purpose = ref("");
const rows = ref<PromptRow[]>([]);
const editor = ref(false);
const draftPurpose = ref("generator");
const draftBody = ref("你是洗衣品牌客服草稿助手。只能依据已发布知识片段回答，不能编造价格和时效。");

async function load(): Promise<void> {
  const query = purpose.value ? `?purpose=${encodeURIComponent(purpose.value)}` : "";
  rows.value = (await api<{ items: PromptRow[] }>(`/api/v1/prompts${query}`)).items;
}

async function createDraft(): Promise<void> {
  try {
    await api("/api/v1/prompts", {
      method: "POST",
      body: JSON.stringify({ purpose: draftPurpose.value, body: draftBody.value }),
    });
    editor.value = false;
    ElMessage.success("草稿已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

async function publish(id: string): Promise<void> {
  try {
    await api(`/api/v1/prompts/${id}/publish`, { method: "POST" });
    ElMessage.success("已发布");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发布失败");
  }
}

onMounted(() => load());
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
</style>

