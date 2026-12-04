<template>
  <div>
    <div class="page-head">
      <div>
        <h2>自动回复</h2>
        <p class="desc">白名单昵称进入 AI。名单外不入库、不回复。边端仍不会在平台页面自动点发送。</p>
      </div>
    </div>
    <section class="page-card">
      <el-radio-group v-model="audience">
        <el-radio value="whitelist">仅白名单</el-radio>
        <el-radio value="all">全部客户</el-radio>
      </el-radio-group>
      <el-input
        v-model="namesText"
        class="names"
        type="textarea"
        :rows="8"
        placeholder="一行一个昵称。仅白名单时生效。"
        :disabled="audience !== 'whitelist'"
      />
      <el-button v-if="canWrite" type="primary" @click="save">保存</el-button>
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
const audience = ref<"all" | "whitelist">("whitelist");
const namesText = ref("");

/** 打开页面时读当前范围和名单。没配过时接口按白名单返回。 */
async function load(): Promise<void> {
  const result = await api<{ audience: "all" | "whitelist"; names: string[] }>("/api/v1/settings/ai-reply");
  audience.value = result.audience;
  namesText.value = result.names.join("\n");
}

/** 保存范围。一行一个昵称，空行丢掉。选全部客户时名单仍会存着，但不会拿来过滤。 */
async function save(): Promise<void> {
  try {
    const names = namesText.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const result = await api<{ audience: "all" | "whitelist"; names: string[] }>("/api/v1/settings/ai-reply", {
      method: "PUT",
      body: JSON.stringify({ audience: audience.value, names }),
    });
    audience.value = result.audience;
    namesText.value = result.names.join("\n");
    ElMessage.success(audience.value === "all" ? "已改为全部客户" : "已保存白名单");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

onMounted(() => {
  void load().catch((error: unknown) => {
    ElMessage.error(error instanceof Error ? error.message : "读取失败");
  });
});
</script>

<style scoped>
.names { display: block; max-width: 480px; margin: 16px 0; }
</style>

