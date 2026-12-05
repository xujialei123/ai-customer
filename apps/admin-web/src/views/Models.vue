<template>
  <div>
    <div class="page-head">
      <div>
        <h2>模型配置</h2>
        <p class="desc">可在此维护供应商与默认模型；密钥加密入库并打码展示。未配置时回退环境变量。平台自动发送请到「自动回复」页配置。</p>
      </div>
      <el-button @click="load">刷新</el-button>
    </div>

    <section class="page-card">
      <div class="section-head">
        <h3 class="section-title">当前生效</h3>
        <div class="head-actions">
          <el-button size="small" :loading="testingEffective === 'generator'" :disabled="!status?.chat.configured" @click="testEffective('generator')">测聊天</el-button>
          <el-button size="small" :loading="testingEffective === 'embedding'" :disabled="!status?.embedding.configured" @click="testEffective('embedding')">测嵌入</el-button>
        </div>
      </div>
      <el-descriptions v-if="status" :column="1" border>
        <el-descriptions-item label="聊天模型">
          {{ status.chat.model || "—" }}
          <el-tag size="small" class="src-tag">{{ sourceLabel(status.chat.source) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="聊天地址">{{ status.chat.base_url || "—" }}</el-descriptions-item>
        <el-descriptions-item label="聊天密钥">{{ status.chat.api_key_masked || "未配置" }}</el-descriptions-item>
        <el-descriptions-item label="聊天可用">{{ status.chat.configured ? "是" : "否" }}</el-descriptions-item>
        <el-descriptions-item label="嵌入模型">
          {{ status.embedding.model || "—" }}
          <el-tag size="small" class="src-tag">{{ sourceLabel(status.embedding.source) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="嵌入地址">{{ status.embedding.base_url || "—" }}</el-descriptions-item>
        <el-descriptions-item label="嵌入维度">{{ status.embedding.dimensions }}</el-descriptions-item>
        <el-descriptions-item label="嵌入密钥">{{ status.embedding.api_key_masked || "未配置" }}</el-descriptions-item>
        <el-descriptions-item label="嵌入可用">{{ status.embedding.configured ? "是" : "否" }}</el-descriptions-item>
        <el-descriptions-item label="自动发送">{{ status.auto_send_enabled ? "白名单开闸" : "关闭" }}</el-descriptions-item>
      </el-descriptions>
      <p v-if="effectiveProbe" class="probe-line" :class="effectiveProbe.ok ? 'ok' : 'fail'">
        {{ effectiveProbe.ok ? "通过" : "失败" }} · {{ effectiveProbe.detail }} · {{ effectiveProbe.latency_ms }}ms
      </p>
    </section>

    <section class="page-card">
      <div class="section-head">
        <h3 class="section-title">供应商</h3>
        <el-button type="primary" size="small" @click="openProvider()">新建</el-button>
      </div>
      <el-table :data="providers" empty-text="还没有供应商，可新建或继续用环境变量">
        <el-table-column prop="name" label="名称" min-width="120" />
        <el-table-column prop="base_url" label="基地址" min-width="220" show-overflow-tooltip />
        <el-table-column label="密钥" width="140">
          <template #default="{ row }">{{ row.api_key_masked || (row.has_api_key ? "****" : "未填") }}</template>
        </el-table-column>
        <el-table-column label="启用" width="80">
          <template #default="{ row }">{{ row.enabled ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column label="" width="100" fixed="right">
          <template #default="{ row }">
            <el-button size="small" @click="openProvider(row)">编辑</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <section class="page-card">
      <div class="section-head">
        <h3 class="section-title">模型</h3>
        <el-button type="primary" size="small" :disabled="providers.length === 0" @click="openModel()">新建</el-button>
      </div>
      <el-table :data="models" empty-text="还没有模型。建议为 generator / embedding 各设一个默认">
        <el-table-column prop="purpose" label="用途" width="110" />
        <el-table-column prop="model_name" label="模型名" min-width="140" />
        <el-table-column prop="provider_name" label="供应商" width="120" />
        <el-table-column label="超时(ms)" width="100" prop="timeout_ms" />
        <el-table-column label="维度" width="80">
          <template #default="{ row }">{{ row.dimensions ?? "—" }}</template>
        </el-table-column>
        <el-table-column label="默认" width="70">
          <template #default="{ row }">{{ row.is_default ? "是" : "" }}</template>
        </el-table-column>
        <el-table-column label="启用" width="70">
          <template #default="{ row }">{{ row.enabled ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column label="" width="280" fixed="right">
          <template #default="{ row }">
            <el-button size="small" @click="openModel(row)">编辑</el-button>
            <el-button size="small" :disabled="row.is_default || !row.enabled" @click="setDefault(row.id)">设默认</el-button>
            <el-button
              size="small"
              :loading="testingModelId === row.id"
              :disabled="row.purpose === 'rerank'"
              @click="testModel(row)"
            >
              测连通
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <el-dialog v-model="providerOpen" :title="providerForm.id ? '编辑供应商' : '新建供应商'" width="480px">
      <el-form label-width="90px">
        <el-form-item label="名称"><el-input v-model="providerForm.name" /></el-form-item>
        <el-form-item label="基地址"><el-input v-model="providerForm.base_url" placeholder="https://…/v1" /></el-form-item>
        <el-form-item :label="providerForm.id ? '轮换密钥' : 'API 密钥'">
          <el-input v-model="providerForm.api_key" type="password" show-password :placeholder="providerForm.id ? '留空表示不改' : ''" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="providerForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="providerOpen = false">取消</el-button>
        <el-button type="primary" @click="saveProvider">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="modelOpen" :title="modelForm.id ? '编辑模型' : '新建模型'" width="480px">
      <el-form label-width="90px">
        <el-form-item v-if="!modelForm.id" label="供应商">
          <el-select v-model="modelForm.provider_id" style="width: 100%">
            <el-option v-for="p in providers" :key="p.id" :label="p.name" :value="p.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="!modelForm.id" label="用途">
          <el-select v-model="modelForm.purpose" style="width: 100%">
            <el-option label="generator（聊天）" value="generator" />
            <el-option label="embedding（嵌入）" value="embedding" />
            <el-option label="planner" value="planner" />
            <el-option label="rerank" value="rerank" />
            <el-option label="summary" value="summary" />
          </el-select>
        </el-form-item>
        <el-form-item label="模型名"><el-input v-model="modelForm.model_name" /></el-form-item>
        <el-form-item label="超时(ms)"><el-input-number v-model="modelForm.timeout_ms" :min="1000" :max="120000" :step="1000" /></el-form-item>
        <el-form-item v-if="modelForm.purpose === 'embedding' || (modelForm.id && editingModelPurpose === 'embedding')" label="维度">
          <el-input-number v-model="modelForm.dimensions" :min="1" :max="8192" />
        </el-form-item>
        <el-form-item v-if="!modelForm.id" label="设为默认">
          <el-switch v-model="modelForm.is_default" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="modelForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="modelOpen = false">取消</el-button>
        <el-button type="primary" @click="saveModel">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";

interface Status {
  chat: {
    configured: boolean;
    source: string;
    base_url: string | null;
    model: string | null;
    api_key_masked: string | null;
  };
  embedding: {
    configured: boolean;
    source: string;
    base_url: string | null;
    model: string | null;
    dimensions: number;
    api_key_masked: string | null;
  };
  auto_send_enabled: boolean;
}

interface ProviderRow {
  id: string;
  name: string;
  base_url: string;
  api_key_masked: string | null;
  has_api_key: boolean;
  enabled: boolean;
}

interface ModelRow {
  id: string;
  provider_id: string;
  provider_name: string;
  model_name: string;
  purpose: string;
  timeout_ms: number;
  dimensions: number | null;
  enabled: boolean;
  is_default: boolean;
}

interface ProbeResult {
  ok: boolean;
  purpose: string;
  model: string | null;
  detail: string;
  latency_ms: number;
}

const status = ref<Status | null>(null);
const providers = ref<ProviderRow[]>([]);
const models = ref<ModelRow[]>([]);
const testingEffective = ref<"generator" | "embedding" | "">("");
const testingModelId = ref("");
const effectiveProbe = ref<ProbeResult | null>(null);

const providerOpen = ref(false);
const providerForm = reactive({
  id: "" as string,
  name: "",
  base_url: "",
  api_key: "",
  enabled: true,
});

const modelOpen = ref(false);
const editingModelPurpose = ref("");
const modelForm = reactive({
  id: "" as string,
  provider_id: "",
  model_name: "",
  purpose: "generator",
  timeout_ms: 12_000,
  dimensions: 1024 as number | null,
  enabled: true,
  is_default: true,
});

function sourceLabel(source: string): string {
  return source === "database" ? "库内" : "环境变量";
}

async function load(): Promise<void> {
  const [s, p, m] = await Promise.all([
    api<Status>("/api/v1/llm/status"),
    api<{ items: ProviderRow[] }>("/api/v1/llm/providers"),
    api<{ items: ModelRow[] }>("/api/v1/llm/models"),
  ]);
  status.value = s;
  providers.value = p.items;
  models.value = m.items;
}

function openProvider(row?: ProviderRow): void {
  providerForm.id = row?.id ?? "";
  providerForm.name = row?.name ?? "";
  providerForm.base_url = row?.base_url ?? "";
  providerForm.api_key = "";
  providerForm.enabled = row?.enabled ?? true;
  providerOpen.value = true;
}

async function saveProvider(): Promise<void> {
  try {
    if (providerForm.id) {
      const body: Record<string, unknown> = {
        name: providerForm.name,
        base_url: providerForm.base_url,
        enabled: providerForm.enabled,
      };
      if (providerForm.api_key.trim()) body.api_key = providerForm.api_key.trim();
      await api(`/api/v1/llm/providers/${providerForm.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    } else {
      await api("/api/v1/llm/providers", {
        method: "POST",
        body: JSON.stringify({
          name: providerForm.name,
          base_url: providerForm.base_url,
          api_key: providerForm.api_key.trim() || undefined,
          enabled: providerForm.enabled,
        }),
      });
    }
    providerOpen.value = false;
    ElMessage.success("已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

function openModel(row?: ModelRow): void {
  modelForm.id = row?.id ?? "";
  modelForm.provider_id = row?.provider_id ?? providers.value[0]?.id ?? "";
  modelForm.model_name = row?.model_name ?? "";
  modelForm.purpose = row?.purpose ?? "generator";
  modelForm.timeout_ms = row?.timeout_ms ?? 12_000;
  modelForm.dimensions = row?.dimensions ?? 1024;
  modelForm.enabled = row?.enabled ?? true;
  modelForm.is_default = row ? row.is_default : true;
  editingModelPurpose.value = row?.purpose ?? "";
  modelOpen.value = true;
}

async function saveModel(): Promise<void> {
  try {
    if (modelForm.id) {
      await api(`/api/v1/llm/models/${modelForm.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          model_name: modelForm.model_name,
          timeout_ms: modelForm.timeout_ms,
          dimensions: modelForm.dimensions,
          enabled: modelForm.enabled,
        }),
      });
    } else {
      await api("/api/v1/llm/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: modelForm.provider_id,
          model_name: modelForm.model_name,
          purpose: modelForm.purpose,
          timeout_ms: modelForm.timeout_ms,
          dimensions: modelForm.purpose === "embedding" ? modelForm.dimensions : null,
          enabled: modelForm.enabled,
          is_default: modelForm.is_default,
        }),
      });
    }
    modelOpen.value = false;
    ElMessage.success("已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

async function setDefault(id: string): Promise<void> {
  try {
    await api(`/api/v1/llm/models/${id}/set-default`, { method: "POST", body: "{}" });
    ElMessage.success("已设为默认");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "设置失败");
  }
}

function showProbe(result: ProbeResult): void {
  if (result.ok) ElMessage.success(`${result.detail}（${result.latency_ms}ms）`);
  else ElMessage.error(`${result.detail}（${result.latency_ms}ms）`);
}

async function testEffective(purpose: "generator" | "embedding"): Promise<void> {
  testingEffective.value = purpose;
  try {
    const result = await api<ProbeResult>("/api/v1/llm/test", {
      method: "POST",
      body: JSON.stringify({ purpose }),
    });
    effectiveProbe.value = result;
    showProbe(result);
  } catch (error) {
    effectiveProbe.value = {
      ok: false,
      purpose,
      model: null,
      detail: error instanceof Error ? error.message : "测试失败",
      latency_ms: 0,
    };
    ElMessage.error(effectiveProbe.value.detail);
  } finally {
    testingEffective.value = "";
  }
}

async function testModel(row: ModelRow): Promise<void> {
  testingModelId.value = row.id;
  try {
    const result = await api<ProbeResult>(`/api/v1/llm/models/${row.id}/test`, {
      method: "POST",
      body: "{}",
    });
    showProbe(result);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "测试失败");
  } finally {
    testingModelId.value = "";
  }
}

onMounted(() => {
  void load();
});
</script>

<style scoped>
.section-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.section-head .section-title {
  margin: 0;
}
.head-actions {
  display: flex;
  gap: 8px;
}
.src-tag {
  margin-left: 8px;
}
.page-card + .page-card {
  margin-top: 16px;
}
.probe-line {
  margin: 12px 0 0;
  font-size: 13px;
}
.probe-line.ok {
  color: #067647;
}
.probe-line.fail {
  color: #b42318;
}
</style>
