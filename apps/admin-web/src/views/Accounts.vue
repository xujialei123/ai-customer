<template>
  <div>
    <div class="page-head">
      <div>
        <h2>平台账号</h2>
        <p class="desc">不保存平台密码。新账号默认暂停，确认本机已登录后再点「启用」。录制扩展请先到「平台录制」发布选择器包。</p>
      </div>
      <el-button v-if="canWrite" type="primary" @click="open = true">登记</el-button>
    </div>

    <section class="page-card guide">
      <div class="guide-head">
        <h3 class="section-title">操作引导</h3>
        <el-button link type="primary" @click="guideOpen = !guideOpen">
          {{ guideOpen ? "收起" : "展开" }}
        </el-button>
      </div>
      <ol v-show="guideOpen" class="guide-steps">
        <li>
          <strong>登记</strong>
          <span>选平台 → 显示名写本系统好认的名字（如「美团经营宝-测试」）→ 平台标识填唯一备注（如 <code>meituan-test</code>），不是密码、不是边端令牌。</span>
        </li>
        <li>
          <strong>启用</strong>
          <span>保存后状态为暂停。本机 Chrome 已登录对应经营宝/来客后，点「启用」，边端才会打开该平台标签、巡检、续租约并入库。</span>
        </li>
        <li>
          <strong>暂停</strong>
          <span>只影响该平台：边端不再新开该平台页、不读列表、不入库、不代发；另一平台若仍为「启用」则照常巡检。</span>
        </li>
        <li>
          <strong>接着做什么</strong>
          <span>到「边端」下载安装包并签发令牌；到「自动回复」配白名单。完整顺序见 <router-link to="/guide">使用引导</router-link>。</span>
        </li>
      </ol>
    </section>

    <section class="page-card">
    <el-table :data="rows" empty-text="没有记录">
      <el-table-column prop="platform_name" label="平台" width="100" />
      <el-table-column prop="name" label="显示名" />
      <el-table-column prop="external_account" label="平台标识" />
      <el-table-column label="自动化" width="120">
        <template #default="{ row }">{{ automationLabel(row.automation_status) }}</template>
      </el-table-column>
      <el-table-column prop="status_reason" label="原因" min-width="160" />
      <el-table-column v-if="canOperate" label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button
            v-if="row.automation_status === 'paused'"
            link
            type="primary"
            @click="activate(row.id)"
          >
            启用
          </el-button>
          <el-button
            v-if="row.automation_status === 'active'"
            link
            type="warning"
            @click="pause(row.id)"
          >
            暂停
          </el-button>
          <el-button
            v-if="row.automation_status === 'risk_hold' && canRecover"
            link
            type="danger"
            @click="recover(row.id)"
          >
            恢复
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
    <el-dialog v-model="open" title="登记平台账号" width="520px">
      <el-form label-width="90px">
        <el-form-item label="平台">
          <div class="chip-row">
            <button
              v-for="p in platforms"
              :key="p.code"
              type="button"
              class="chip"
              :class="{ active: form.platform_code === p.code }"
              @click="form.platform_code = p.code"
            >
              {{ p.source === "recorded" ? `${p.name}（录制）` : p.name }}
            </button>
          </div>
          <p v-if="platforms.length === 0" class="hint">暂无平台配置，请先到「平台录制」新增，或使用内置平台种子数据。</p>
        </el-form-item>
        <el-form-item label="显示名">
          <el-input v-model="form.name" placeholder="例如：美团经营宝-测试" />
          <p class="hint">只在本系统列表里看，随便起好认的名字即可。</p>
        </el-form-item>
        <el-form-item label="平台标识">
          <el-input v-model="form.external_account" placeholder="例如：meituan-test 或店铺对外编号" />
          <p class="hint">本系统内唯一备注，不是密码，也不是边端令牌。可填店铺名/商户号；没有就填 meituan-1。</p>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="open = false">取消</el-button>
        <el-button type="primary" @click="create">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { api } from "../api";
import { automationLabel } from "../labels";
import { useSession } from "../session";

const session = useSession();
const canWrite = computed(() => session.permissions.includes("channel.write"));
const canOperate = computed(() => session.permissions.includes("channel.operate"));
const canRecover = computed(() => session.permissions.includes("rpa.account.recover"));
const rows = ref<Record<string, string | null>[]>([]);
const platforms = ref<{ code: string; name: string; source: string }[]>([]);
const open = ref(false);
const guideOpen = ref(true);
const form = reactive({ platform_code: "meituan", name: "", external_account: "" });

async function load(): Promise<void> {
  const [accounts, platformData] = await Promise.all([
    api<{ items: typeof rows.value }>("/api/v1/platform-accounts"),
    api<{ items: typeof platforms.value }>("/api/v1/recording/platforms"),
  ]);
  rows.value = accounts.items;
  platforms.value = platformData.items;
  if (!form.platform_code && platforms.value[0]) form.platform_code = platforms.value[0].code;
}

async function create(): Promise<void> {
  try {
    if (!form.name.trim()) {
      ElMessage.warning("请填写显示名");
      return;
    }
    await api("/api/v1/platform-accounts", {
      method: "POST",
      body: JSON.stringify({
        platform_code: form.platform_code,
        name: form.name.trim(),
        external_account: form.external_account.trim() || undefined,
      }),
    });
    open.value = false;
    form.name = "";
    form.external_account = "";
    ElMessage.success("已登记，默认暂停。确认登录后请点「启用」");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

async function activate(id: string): Promise<void> {
  try {
    await api(`/api/v1/platform-accounts/${id}/activate`, {
      method: "POST",
      body: JSON.stringify({ reason: "人工启用巡检" }),
    });
    ElMessage.success("已启用，边端下轮心跳可续租约");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "启用失败");
  }
}

async function pause(id: string): Promise<void> {
  try {
    await api(`/api/v1/platform-accounts/${id}/pause`, {
      method: "POST",
      body: JSON.stringify({ reason: "人工暂停" }),
    });
    ElMessage.success("已暂停");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "暂停失败");
  }
}

async function recover(id: string): Promise<void> {
  try {
    const { value } = await ElMessageBox.prompt("请填写恢复原因", "从风控恢复", {
      confirmButtonText: "恢复",
      cancelButtonText: "取消",
      inputPlaceholder: "例如：已确认只有一台边端在线",
      inputValidator: (v) => (v && v.trim().length >= 2 ? true : "至少两个字"),
    });
    await api(`/api/v1/platform-accounts/${id}/resume`, {
      method: "POST",
      body: JSON.stringify({ reason: value.trim() }),
    });
    ElMessage.success("已恢复为启用");
    await load();
  } catch (error) {
    if (error === "cancel") return;
    ElMessage.error(error instanceof Error ? error.message : "恢复失败");
  }
}

onMounted(load);
</script>

<style scoped>
.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  border: 1px solid var(--border, #d0d5dd);
  background: #fff;
  border-radius: 8px;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 13px;
}
.chip.active {
  border-color: var(--el-color-primary, #409eff);
  color: var(--el-color-primary, #409eff);
  background: var(--el-color-primary-light-9, #ecf5ff);
}
.hint {
  margin: 6px 0 0;
  color: #667085;
  font-size: 12px;
  line-height: 1.4;
}
.guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.guide-steps {
  margin: 0;
  padding-left: 1.25rem;
  color: #344054;
  line-height: 1.55;
}
.guide-steps li {
  margin: 0.65rem 0;
}
.guide-steps li strong {
  display: block;
  margin-bottom: 0.15rem;
  color: #101828;
}
.guide-steps li span {
  font-size: 13px;
}
.guide-steps code {
  font-size: 12px;
  padding: 0 4px;
  background: #f2f4f7;
  border-radius: 4px;
}
</style>
