<template>
  <div>
    <div class="page-head">
      <div>
        <h2>业务配置</h2>
        <p class="desc">只允许非密钥开关。模型密钥请到「模型配置」页维护；企微 Webhook、订单令牌仍只走环境变量。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
    <el-table :data="items" empty-text="没有配置项">
      <el-table-column prop="key" label="键" width="260" />
      <el-table-column label="来源" width="100">
        <template #default="{ row }">{{ row.source === "database" ? "库内" : "默认" }}</template>
      </el-table-column>
      <el-table-column label="值">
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

interface ConfigRow {
  key: string;
  value: unknown;
  source: string;
}

const items = ref<ConfigRow[]>([]);
const editors = reactive<Record<string, string>>({});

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

