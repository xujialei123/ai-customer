<template>
  <div>
    <div class="page-head">
      <div>
        <h2>通知 · 值班群</h2>
        <p class="desc">{{ hint }}</p>
      </div>
      <el-button @click="reload">刷新</el-button>
    </div>

    <section class="page-card guide">
      <div class="guide-head">
        <h3 class="section-title">配置教程</h3>
        <el-button link type="primary" @click="guideOpen = !guideOpen">
          {{ guideOpen ? "收起" : "展开" }}
        </el-button>
      </div>
      <ol v-show="guideOpen" class="guide-steps">
        <li>
          <strong>在企业微信建群机器人</strong>
          <span>打开客服值班群 → 群设置 → 群机器人 → 添加 → 新建机器人 → 复制 Webhook 地址（形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…）。</span>
        </li>
        <li>
          <strong>粘贴到下方并保存</strong>
          <span>完整地址只在保存时提交一次，之后页面只显示末四位。需要更换时重新粘贴覆盖即可。</span>
        </li>
        <li>
          <strong>点「发送测试」</strong>
          <span>值班群应立刻收到「客服系统连通测试」。收不到则核对机器人是否被删、地址是否过期。</span>
        </li>
        <li>
          <strong>生效范围</strong>
          <span>转人工、超时未认领、边端/账号异常等会推到此群。群里回复「收到」不会认领会话，认领只在工作台。</span>
        </li>
        <li>
          <strong>与环境变量的关系</strong>
          <span>优先用本页保存的品牌配置；清除后回退到服务器环境变量 <code>WECOM_WEBHOOK_URL</code>。两者都空时只记账为「未发送」，不会假装已通知。</span>
        </li>
      </ol>
    </section>

    <section class="page-card">
      <h3 class="section-title">Webhook 配置</h3>
      <el-descriptions :column="1" border class="meta">
        <el-descriptions-item label="当前来源">{{ sourceText }}</el-descriptions-item>
        <el-descriptions-item label="末四位">{{ settings?.tail || "—" }}</el-descriptions-item>
        <el-descriptions-item label="环境变量兜底">{{ settings?.env_configured ? "已配置" : "未配置" }}</el-descriptions-item>
      </el-descriptions>

      <template v-if="canWrite">
        <el-form class="form" label-width="110px" @submit.prevent="save">
          <el-form-item label="Webhook">
            <el-input
              v-model="webhookInput"
              type="password"
              show-password
              clearable
              placeholder="粘贴完整 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…"
              autocomplete="off"
            />
          </el-form-item>
          <div class="actions">
            <el-button type="primary" :loading="saving" @click="save">保存</el-button>
            <el-button :loading="testing" @click="testSend">发送测试</el-button>
            <el-button
              v-if="settings?.has_brand_webhook"
              :loading="clearing"
              @click="clearBrand"
            >
              清除品牌配置
            </el-button>
          </div>
          <p class="hint">
            完整地址不会回显。审计只记「已变更」，不落库明文。勿把 Webhook 写进 Git。
          </p>
        </el-form>
      </template>
      <p v-else class="hint">当前账号只有查看权限；修改需要 config.write。</p>
    </section>

    <section class="page-card">
      <h3 class="section-title">最近通知</h3>
      <el-table :data="items" empty-text="还没有企业微信通知">
        <el-table-column label="状态" width="120">
          <template #default="{ row }">{{ statusText(row.status) }}</template>
        </el-table-column>
        <el-table-column label="已读" width="80">
          <template #default="{ row }">{{ row.read ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column prop="markdown" label="正文" />
        <el-table-column label="时间" width="200">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="" width="100">
          <template #default="{ row }">
            <el-button v-if="!row.read" link @click="markRead(row.id)">标已读</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface Notice {
  id: string;
  status: string;
  markdown: string;
  created_at: string;
  read: boolean;
}

interface WecomSettings {
  configured: boolean;
  source: "database" | "env" | "none";
  tail: string | null;
  has_brand_webhook: boolean;
  env_configured: boolean;
}

const session = useSession();
const canWrite = computed(() => session.permissions.includes("config.write"));
const guideOpen = ref(true);
const settings = ref<WecomSettings | null>(null);
const items = ref<Notice[]>([]);
const webhookInput = ref("");
const saving = ref(false);
const testing = ref(false);
const clearing = ref(false);

const hint = computed(() => {
  const s = settings.value;
  if (!s) return "正在读取企业微信配置";
  if (!s.configured) return "还没配置值班群。升级只会记成未发送，不会假装已经发到群里。";
  if (s.source === "database") {
    return `已用品牌配置接通值班群，地址只显示末四位 ${s.tail ?? ""}。群里回复不会改变会话。`;
  }
  return `当前使用环境变量接通值班群，地址只显示末四位 ${s.tail ?? ""}。可在本页保存品牌配置覆盖。`;
});

const sourceText = computed(() => {
  const s = settings.value?.source;
  if (s === "database") return "品牌配置（管理后台）";
  if (s === "env") return "环境变量 WECOM_WEBHOOK_URL";
  return "未配置";
});

const statusText = (status: string) =>
  ({ unsent: "未发送", sent: "已发送", failed: "发送失败", pending: "处理中" }[status] ?? status);

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

async function loadSettings(): Promise<void> {
  settings.value = await api<WecomSettings>("/api/v1/settings/wecom");
}

async function loadList(): Promise<void> {
  const data = await api<{ items: Notice[] }>("/api/v1/notifications");
  items.value = data.items;
}

async function reload(): Promise<void> {
  await loadSettings();
  await loadList();
}

async function save(): Promise<void> {
  const url = webhookInput.value.trim();
  if (!url) {
    ElMessage.warning("请先粘贴完整 Webhook 地址");
    return;
  }
  saving.value = true;
  try {
    settings.value = await api<WecomSettings>("/api/v1/settings/wecom", {
      method: "PUT",
      body: JSON.stringify({ webhook_url: url }),
    });
    webhookInput.value = "";
    ElMessage.success("已保存");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  } finally {
    saving.value = false;
  }
}

async function clearBrand(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      "清除后本品牌改用环境变量（若有）。确定继续？",
      "清除品牌配置",
      { type: "warning" },
    );
  } catch {
    return;
  }
  clearing.value = true;
  try {
    settings.value = await api<WecomSettings>("/api/v1/settings/wecom", {
      method: "PUT",
      body: JSON.stringify({ clear: true }),
    });
    ElMessage.success("已清除品牌配置");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "清除失败");
  } finally {
    clearing.value = false;
  }
}

async function testSend(): Promise<void> {
  testing.value = true;
  try {
    const body: { webhook_url?: string } = {};
    const draft = webhookInput.value.trim();
    if (draft) body.webhook_url = draft;
    const result = await api<{ ok: boolean; message: string }>("/api/v1/settings/wecom/test", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (result.ok) ElMessage.success(result.message);
    else ElMessage.warning(result.message);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "测试失败");
  } finally {
    testing.value = false;
  }
}

async function markRead(id: string): Promise<void> {
  await api(`/api/v1/notifications/${id}/read`, { method: "POST", body: "{}" });
  await loadList();
}

onMounted(() => {
  void reload();
});
</script>

<style scoped>
.guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.guide-steps {
  margin: 8px 0 0;
  padding-left: 1.2em;
  line-height: 1.55;
}
.guide-steps li {
  margin-bottom: 10px;
}
.guide-steps strong {
  display: block;
  margin-bottom: 2px;
}
.guide-steps span {
  color: var(--el-text-color-regular);
  font-size: 13px;
}
.section-title {
  margin: 0 0 12px;
  font-size: 15px;
}
.meta {
  margin-bottom: 16px;
  max-width: 640px;
}
.form {
  max-width: 720px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.5;
}
</style>
