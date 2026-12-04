<template>
  <div>
    <div class="page-head">
      <div>
        <h2>转人工词</h2>
        <p class="desc">只使用已发布的词。草稿不生效。发布前会跑样例回归。</p>
      </div>
      <div class="actions">
        <el-button v-if="canWrite" @click="saveDraft">保存草稿</el-button>
        <el-button v-if="canPublish" type="primary" @click="publish">发布</el-button>
      </div>
    </div>
    <section class="page-card columns">
      <div>
        <h3>已发布</h3>
        <p>{{ published.join("、") || "还没有" }}</p>
      </div>
      <div>
        <h3>草稿</h3>
        <el-input v-model="draftText" type="textarea" :rows="8" placeholder="一行一个词" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

const session = useSession();
const canWrite = computed(() => session.permissions.includes("config.write"));
const canPublish = computed(() => session.permissions.includes("rule.publish"));
const published = ref<string[]>([]);
const draftText = ref("");

async function load(): Promise<void> {
  const data = await api<{ published: string[]; draft: string[] | null }>("/api/v1/settings/handover-words");
  published.value = data.published;
  draftText.value = (data.draft ?? data.published).join("\n");
}

async function save(quiet = false): Promise<void> {
  const data = await api<{ published: string[]; draft: string[] | null }>("/api/v1/settings/handover-words", {
    method: "PUT",
    body: JSON.stringify({ words: draftText.value.split(/\n/) }),
  });
  published.value = data.published;
  draftText.value = (data.draft ?? []).join("\n");
  if (!quiet) ElMessage.success("草稿已保存，已发布的词没有变");
}

async function saveDraft(): Promise<void> {
  try {
    await save(false);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

async function publish(): Promise<void> {
  try {
    await save(true);
    const data = await api<{ published: string[]; draft: string[] | null }>("/api/v1/settings/handover-words/publish", { method: "POST" });
    published.value = data.published;
    draftText.value = data.published.join("\n");
    ElMessage.success("已发布，之后的建议使用这张词表");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发布失败");
  }
}

onMounted(() => load());
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.columns { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
h3 { margin: 0 0 12px; font-size: 15px; }
</style>

