<template>
  <div>
    <div class="page-head">
      <div>
        <h2>客服与团队</h2>
        <p class="desc">在线状态由客服自己切换。最大并发在认领时生效。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>
    <section class="page-card">
    <el-table :data="items" empty-text="没有客服账号">
      <el-table-column prop="name" label="姓名" width="140" />
      <el-table-column prop="email" label="邮箱" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">{{ presenceText(row.presence) }}</template>
      </el-table-column>
      <el-table-column prop="open_conversations" label="进行中会话" width="120" />
      <el-table-column label="最大并发" width="180">
        <template #default="{ row }">
          <el-input-number v-model="row.max_concurrent" :min="1" :max="100" size="small" />
          <el-button size="small" link @click="save(row)">保存</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface AgentRow {
  user_id: string;
  name: string;
  email: string;
  presence: string;
  max_concurrent: number;
  open_conversations: number;
}

const session = useSession();
const items = ref<AgentRow[]>([]);
const presenceText = (value: string) => ({ online: "在线", busy: "忙碌", offline: "离线" }[value] ?? value);

async function load(): Promise<void> {
  const data = await api<{ items: AgentRow[] }>("/api/v1/agents");
  items.value = data.items;
}

async function save(row: AgentRow): Promise<void> {
  if (!session.permissions.includes("agent.write")) {
    ElMessage.error("没有调整并发的权限");
    return;
  }
  try {
    await api(`/api/v1/agents/${row.user_id}`, {
      method: "PATCH",
      body: JSON.stringify({ max_concurrent: row.max_concurrent }),
    });
    ElMessage.success("已保存");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

onMounted(() => load());
</script>

