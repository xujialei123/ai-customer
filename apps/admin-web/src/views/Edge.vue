<template>
  <div>
    <div class="page-head">
      <div>
        <h2>边端</h2>
        <p class="desc">生产只使用一台客服电脑跑边端。关掉后约 30 秒变离线。本页不发送消息，也不保存平台密码。</p>
      </div>
      <el-button v-if="canRead" type="primary" :loading="downloading" @click="downloadKit">下载边端安装包</el-button>
    </div>

    <section class="page-card">
      <h3 class="section-title">客服机怎么开（尽量少敲命令）</h3>
      <ol class="guide-list">
        <li>本机先装好 <strong>Node.js 22+</strong>（执行一次 <code>corepack enable</code>）和 <strong>Chrome</strong>。</li>
        <li>在本页点 <strong>下载边端安装包</strong>，解压到固定目录（如 <code>D:\aic-edge</code>）。</li>
        <li>对「本机边端」点 <strong>签发令牌</strong>，复制注册令牌（只显示一次）。</li>
        <li>解压目录双击 <strong>1-setup.bat</strong>（或「首次配置.bat」）：填云端地址（本站）和令牌；首次会自动装依赖。</li>
        <li>以后每天双击 <strong>2-start.bat</strong>；卡住用 <strong>4-restart.bat</strong>；只关边端用 <strong>3-stop.bat</strong>。</li>
        <li>Chrome 里保持经营宝/来客已登录。</li>
        <li>完整管理员说明见侧栏 <router-link to="/guide">使用引导</router-link>。</li>
      </ol>
      <p class="hint">
        边端必须在能打开平台客服页的那台 Windows 上跑，不能在纯网页里远程启动。
        同一时间只能一台在线。安装包不含令牌和密码；详见包内 <code>说明.txt</code>。
      </p>
    </section>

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
import { ElMessage, ElMessageBox } from "element-plus";
import { accessToken, api } from "../api";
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
const canRead = computed(() => session.permissions.includes("rpa.read"));
const canWrite = computed(() => session.permissions.includes("rpa.write"));
const rows = ref<WorkerRow[]>([]);
const downloading = ref(false);
let timer = 0;

async function load(): Promise<void> {
  rows.value = (await api<{ items: WorkerRow[] }>("/api/v1/rpa/workers")).items;
}

async function downloadKit(): Promise<void> {
  if (downloading.value) return;
  downloading.value = true;
  try {
    const response = await fetch("/api/v1/rpa/edge-kit", {
      headers: { authorization: `Bearer ${accessToken()}` },
    });
    if (!response.ok) {
      let message = `下载失败（HTTP ${response.status}）`;
      try {
        const body = (await response.json()) as { error?: { message?: string } };
        if (body.error?.message) message = body.error.message;
      } catch {
        // 非 JSON 错误体
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "aic-edge-win.zip";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    ElMessage.success("已开始下载边端安装包");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载失败");
  } finally {
    downloading.value = false;
  }
}

async function issue(id: string): Promise<void> {
  const result = await api<{ registration_token: string }>(`/api/v1/rpa/workers/${id}/enrollment`, { method: "POST" });
  await ElMessageBox.alert(
    `注册令牌只显示这一次：\n\n${result.registration_token}\n\n请到客服机解压目录双击「首次配置.bat」（或 1-setup.bat），按提示粘贴云端地址和此令牌。不要发到群里、不要写入仓库。`,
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

<style scoped>
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.section-title {
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 600;
}
.page-card + .page-card {
  margin-top: 16px;
}
.guide-list {
  margin: 0 0 10px;
  padding-left: 1.25rem;
  color: #344054;
  font-size: 13px;
  line-height: 1.6;
}
.guide-list li {
  margin-bottom: 6px;
}
.guide-list code,
.hint code {
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 4px;
  background: #f2f4f7;
}
.hint {
  margin: 0;
  color: #667085;
  font-size: 12px;
  line-height: 1.55;
}
</style>
