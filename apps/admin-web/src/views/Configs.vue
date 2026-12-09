<template>
  <div>
    <div class="page-head">
      <div>
        <h2>业务配置</h2>
        <p class="desc">只允许非密钥开关。模型密钥请到「模型配置」；值班群 Webhook 请到「通知 · 值班群」；订单令牌仍走环境变量。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
    <el-table :data="items" empty-text="没有配置项">
      <el-table-column label="配置项" min-width="160">
        <template #default="{ row }">
          <div class="cfg-name">{{ meta(row.key).name }}</div>
          <div class="cfg-key">{{ row.key }}</div>
        </template>
      </el-table-column>
      <el-table-column label="说明" min-width="240">
        <template #default="{ row }">
          <span class="cfg-hint">{{ meta(row.key).hint }}</span>
        </template>
      </el-table-column>
      <el-table-column label="来源" width="100">
        <template #default="{ row }">{{ row.source === "database" ? "库内" : "默认" }}</template>
      </el-table-column>
      <el-table-column label="值" min-width="220">
        <template #default="{ row }">
          <el-input v-model="editors[row.key]" type="textarea" :rows="2" />
        </template>
      </el-table-column>
      <el-table-column label="" width="100">
        <template #default="{ row }">
          <el-button size="small" @click="save(row.key)">保存</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { configMeta, type ConfigMeta } from "../labels";

interface ConfigRow {
  key: string;
  value: unknown;
  source: string;
}

const items = ref<ConfigRow[]>([]);
const editors = reactive<Record<string, string>>({});

function meta(key: string): ConfigMeta {
  return configMeta(key);
}

async function load(): Promise<void> {
  const data = await api<{ items: ConfigRow[] }>("/api/v1/configs");
  items.value = data.items;
  for (const item of data.items) {
    editors[item.key] = JSON.stringify(item.value, null, 2);
  }
}

async function save(key: string): Promise<void> {
  try {
    const value = JSON.parse(editors[key] ?? "null") as unknown;
    await api(`/api/v1/configs/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    });
    ElMessage.success("已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

onMounted(() => load());
</script>

<style scoped>
.cfg-name {
  font-weight: 600;
}
.cfg-key {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.cfg-hint {
  color: var(--el-text-color-regular);
  line-height: 1.45;
  font-size: 13px;
}
</style>
