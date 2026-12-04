<template>
  <div>
    <div class="page-head">
      <div>
        <h2>边端</h2>
        <p class="desc">生产只使用一台电脑。关掉边端后约 30 秒变为离线。这一页不发送消息，也不保存平台密码。</p>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="没有边端">
      <el-table-column prop="name" label="名称" width="120" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">{{ statusText(row.status) }}</template>
      </el-table-column>
      <el-table-column label="Chrome" width="90">
        <template #default="{ row }">{{ row.chrome_connected ? "可连" : "未连" }}</template>
      </el-table-column>
      <el-table-column label="美团" width="110">
        <template #default="{ row }">{{ pageText(row.meituan_page) }}</template>
      </el-table-column>
      <el-table-column label="抖音" width="110">
        <template #default="{ row }">{{ pageText(row.douyin_page) }}</template>
      </el-table-column>
      <el-table-column label="指纹命中" min-width="140">
        <template #default="{ row }">{{ (row.detected_platforms ?? []).join("、") || "—" }}</template>
      </el-table-column>
      <el-table-column label="未知主机" min-width="140">
        <template #default="{ row }">{{ (row.unknown_tab_hosts ?? []).join("、") || "—" }}</template>
      </el-table-column>
      <el-table-column prop="patrol_reason" label="本轮" />
      <el-table-column label="" width="140">
        <template #default="{ row }">
          <el-button v-if="canWrite && row.role === 'active' && row.status !== 'disabled'" link @click="issue(row.id)">签发令牌</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface WorkerRow {
  id: string;
  name: string;
  role: string;
  status: string;
  chrome_connected: boolean;
  meituan_page: string;
  douyin_page: string;
  detected_platforms?: string[];
  unknown_tab_hosts?: string[];
  patrol_reason: string;
}

const session = useSession();
const canWrite = computed(() => session.permissions.includes("rpa.write"));
const rows = ref<WorkerRow[]>([]);
let timer = 0;

async function load(): Promise<void> {
  rows.value = (await api<{ items: WorkerRow[] }>("/api/v1/rpa/workers")).items;
}

async function issue(id: string): Promise<void> {
  const result = await api<{ registration_token: string }>(`/api/v1/rpa/workers/${id}/enrollment`, { method: "POST" });
  await ElMessageBox.alert(
    `注册令牌只显示这一次：\n${result.registration_token}\n\n边端用它换取长期凭证。不要写入仓库。`,
    "边端注册令牌",
  );
}

function statusText(status: string): string {
  if (status === "online") return "在线";
  if (status === "disabled") return "停用";
  return "离线";
}

function pageText(page: string): string {
  if (page === "ready") return "可读取";
  if (page === "login_required") return "需要登录";
  if (page === "page_broken") return "页面失效";
  return "未打开";
}

onMounted(() => {
  void load();
  timer = window.setInterval(() => void load(), 10_000);
});
onUnmounted(() => window.clearInterval(timer));
</script>

