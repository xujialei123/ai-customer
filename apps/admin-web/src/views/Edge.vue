<template>
  <div>
    <div class="page-head">
      <div>
        <h2>边端</h2>
        <p class="desc">生产只使用一台客服电脑跑边端。关掉后约 30 秒变离线。本页不发送消息，也不保存平台密码。</p>
      </div>
      <div v-if="canRead" class="head-actions">
        <el-button type="primary" :loading="downloadingInstaller" :disabled="kitStatus.installer === false" @click="downloadInstaller">
          下载 Windows 安装包
        </el-button>
        <el-button :loading="downloadingZip" :disabled="kitStatus.zip === false" @click="downloadZip">
          下载 ZIP 脚本包
        </el-button>
      </div>
    </div>

    <section class="page-card">
      <h3 class="section-title">客服机怎么开（两种安装方式）</h3>
      <ol class="guide-list">
        <li>本机先装好 <strong>Chrome</strong>。推荐用 <strong>Windows 安装包</strong>（自带 Node，双击 Setup）；也可下 <strong>ZIP 脚本包</strong>（需本机 Node.js 22+，解压后跑 bat）。</li>
        <li>
          <strong>Windows 安装包：</strong>下载 <code>AIC-Edge-Setup-x64.exe</code> → 双击安装 → 开始菜单打开 AIC Edge（无有效配置时会问地址与令牌）。换后台用「AIC Edge Reconfigure」。
        </li>
        <li>
          <strong>ZIP 脚本包：</strong>下载解压到固定目录（如 <code>D:\aic-edge</code>）→ 双击 <strong>1-setup.bat</strong> 填地址与令牌 → 日常 <strong>2-start.bat</strong>。
        </li>
        <li>对「本机边端」点 <strong>签发令牌</strong>，复制注册令牌（只显示一次）。</li>
        <li>Chrome 里保持经营宝/来客已登录；完整说明见侧栏 <router-link class="guide-link" to="/guide">使用引导</router-link>。</li>
      </ol>
      <p class="hint">
        边端必须在能打开平台客服页的那台 Windows 上跑。同一时间只能一台在线。
        安装包不含令牌和密码。已用 ZIP 的机器改用安装包前，先停掉旧边端。
      </p>
    </section>

    <section class="page-card table-card">
      <el-table :data="rows" empty-text="没有边端">
        <el-table-column prop="name" label="名称" width="120" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <span class="status-pill" :data-status="row.status">{{ statusText(row.status) }}</span>
          </template>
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
        <el-table-column prop="patrol_reason" label="本轮" min-width="180" show-overflow-tooltip />
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="canWrite && row.role === 'active' && row.status !== 'disabled'"
              type="primary"
              link
              :loading="issuingId === row.id"
              @click="issue(row.id)"
            >
              签发令牌
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <el-dialog
      v-model="tokenDialog.visible"
      title="边端注册令牌"
      width="560px"
      align-center
      destroy-on-close
      :close-on-click-modal="false"
    >
      <p class="token-warn">只显示这一次。请马上复制到客服机，不要发到群里，也不要写入仓库。</p>
      <div class="token-box">
        <code class="token-value">{{ tokenDialog.token }}</code>
        <el-button type="primary" :disabled="!tokenDialog.token" @click="copyToken">复制令牌</el-button>
      </div>
      <p class="token-hint">
        Windows 安装包：启动后按提示粘贴云端地址和此令牌。ZIP 脚本包：解压目录双击「首次配置.bat」粘贴。
      </p>
      <template #footer>
        <el-button @click="tokenDialog.visible = false">关闭</el-button>
        <el-button type="primary" :disabled="!tokenDialog.token" @click="copyToken">复制令牌</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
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
const downloadingZip = ref(false);
const downloadingInstaller = ref(false);
const kitStatus = reactive<{ zip: boolean | null; installer: boolean | null }>({
  zip: null,
  installer: null,
});
const issuingId = ref("");
const tokenDialog = reactive({
  visible: false,
  token: "",
});
let timer = 0;

async function load(): Promise<void> {
  rows.value = (await api<{ items: WorkerRow[] }>("/api/v1/rpa/workers")).items;
}

async function loadKitStatus(): Promise<void> {
  try {
    const status = await api<{ zip: boolean; installer: boolean }>("/api/v1/rpa/edge-kit/status");
    kitStatus.zip = status.zip;
    kitStatus.installer = status.installer;
  } catch {
    kitStatus.zip = null;
    kitStatus.installer = null;
  }
}

async function downloadBinary(path: string, fileName: string, loading: typeof downloadingZip): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    const response = await fetch(path, {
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
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    ElMessage.success(`已开始下载 ${fileName}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载失败");
  } finally {
    loading.value = false;
  }
}

function downloadZip(): Promise<void> {
  return downloadBinary("/api/v1/rpa/edge-kit", "aic-edge-win.zip", downloadingZip);
}

function downloadInstaller(): Promise<void> {
  return downloadBinary("/api/v1/rpa/edge-kit/installer", "AIC-Edge-Setup-x64.exe", downloadingInstaller);
}

async function issue(id: string): Promise<void> {
  if (issuingId.value) return;
  issuingId.value = id;
  try {
    const result = await api<{ registration_token: string }>(`/api/v1/rpa/workers/${id}/enrollment`, {
      method: "POST",
    });
    tokenDialog.token = result.registration_token;
    tokenDialog.visible = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "签发失败");
  } finally {
    issuingId.value = "";
  }
}

async function copyToken(): Promise<void> {
  const token = tokenDialog.token.trim();
  if (!token) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(token);
    } else {
      const area = document.createElement("textarea");
      area.value = token;
      area.setAttribute("readonly", "true");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    ElMessage.success("令牌已复制");
  } catch {
    ElMessage.error("复制失败，请手动选中令牌复制");
  }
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
  void loadKitStatus();
  timer = window.setInterval(() => void load(), 10_000);
});
onUnmounted(() => window.clearInterval(timer));
</script>

<style scoped>
.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.section-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 650;
  color: var(--text-primary);
}

.page-card + .page-card {
  margin-top: 16px;
}

.table-card {
  padding: 12px 16px 16px;
}

.guide-list {
  margin: 0 0 12px;
  padding-left: 1.25rem;
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.65;
}

.guide-list li {
  margin-bottom: 8px;
}

.guide-list code,
.hint code {
  font-size: 12px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-muted);
  border: 1px solid var(--border);
  color: var(--text-primary);
}

.guide-link {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.hint {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.55;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: #f3f4f6;
  color: #4b5563;
}

.status-pill[data-status="online"] {
  background: #ecfdf3;
  color: #067647;
}

.status-pill[data-status="disabled"] {
  background: #fef3f2;
  color: #b42318;
}

.token-warn {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: #fff7ed;
  border: 1px solid #fed7aa;
  color: #9a3412;
  font-size: 13px;
  line-height: 1.5;
}

.token-box {
  display: flex;
  align-items: stretch;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-muted);
}

.token-value {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: #fff;
  border: 1px solid var(--border);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.45;
  word-break: break-all;
  color: var(--text-primary);
}

.token-hint {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.55;
}
</style>
