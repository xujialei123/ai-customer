<template>
  <div>
    <div class="page-head">
      <div>
        <h2>规则</h2>
        <p class="desc">管理客服规则。发布前校验样例，仅已发布版本生效。</p>
      </div>
      <div class="actions">
        <el-button @click="save" :disabled="!canWrite">保存草稿</el-button>
        <el-button type="primary" @click="publish" :disabled="!canPublish">发布</el-button>
      </div>
    </div>
    <section class="page-card">
      <div class="panel-toolbar">
        <strong>规则 JSON</strong>
        <el-tag effect="plain" type="info">已发布版本 {{ publishedLabel }}</el-tag>
      </div>
      <el-input v-model="draftText" class="rule-editor" aria-label="规则 JSON" type="textarea" :rows="22" :disabled="!canWrite" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface RuleBundle {
  published: { version_no: number; document: unknown; published_at: string | null } | null;
  draft: { version_no: number; document: unknown } | null;
}

const session = useSession();
const draftText = ref("");
const publishedLabel = ref("无");
const canWrite = computed(() => session.permissions.includes("rule.write"));
const canPublish = computed(() => session.permissions.includes("rule.publish"));

async function load(): Promise<void> {
  const data = await api<RuleBundle>("/api/v1/settings/rules");
  publishedLabel.value = data.published ? `v${data.published.version_no}` : "无";
  const document = data.draft?.document ?? data.published?.document ?? { rules: [] };
  draftText.value = JSON.stringify(document, null, 2);
}

async function save(): Promise<void> {
  let document: unknown;
  try {
    document = JSON.parse(draftText.value);
  } catch {
    ElMessage.error("草稿不是合法 JSON");
    return;
  }
  await api("/api/v1/settings/rules", { method: "PUT", body: JSON.stringify({ document }) });
  ElMessage.success("草稿已保存");
  await load();
}

async function publish(): Promise<void> {
  await save();
  await api("/api/v1/settings/rules/publish", { method: "POST", body: "{}" });
  ElMessage.success("已发布");
  await load();
}

onMounted(() => load());
</script>

<style scoped>
.rule-editor :deep(textarea) { font-family: Consolas, monospace; line-height: 1.65; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.muted { margin: 0 0 12px; }
</style>

