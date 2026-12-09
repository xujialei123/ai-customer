<template>
  <div>
    <div class="page-head">
      <div>
        <h2>门店</h2>
        <p class="desc">门店只是收衣点，不是客服主体。停用而不是删除。</p>
      </div>
      <div class="actions">
        <el-button v-if="canWrite" @click="importer = true">批量导入</el-button>
        <el-button v-if="canWrite" type="primary" @click="open = true">新建</el-button>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="没有记录">
      <el-table-column prop="store_code" label="编号" width="140" />
      <el-table-column prop="name" label="名称" />
      <el-table-column prop="address" label="地址" />
      <el-table-column prop="contact_phone" label="电话" width="140" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">{{ statusLabel(row.status) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="120">
        <template #default="{ row }">
          <el-button v-if="canWrite && row.status !== 'closed'" link @click="closeStore(row.id)">停用</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
    <el-dialog v-model="open" title="新建门店" width="480px">
      <el-form label-width="90px">
        <el-form-item label="编号"><el-input v-model="form.store_code" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="地址"><el-input v-model="form.address" /></el-form-item>
        <el-form-item label="电话"><el-input v-model="form.contact_phone" /></el-form-item>
        <el-form-item label="SaaS 门店"><el-input v-model="form.saas_store_id" placeholder="对应全部订单里的 storeId" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="open = false">取消</el-button>
        <el-button type="primary" @click="create">保存</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="importer" title="批量导入" width="640px">
      <p>第一行写表头：编号,名称,地址,电话。失败的行会列在下面，不会被悄悄跳过。</p>
      <el-input v-model="csv" type="textarea" :rows="8" placeholder="编号,名称,地址,电话" />
      <el-table v-if="importErrors.length" :data="importErrors" empty-text="">
        <el-table-column prop="row" label="行" width="80" />
        <el-table-column prop="store_code" label="编号" width="140" />
        <el-table-column prop="message" label="原因" />
      </el-table>
      <template #footer>
        <el-button @click="importer = false">关闭</el-button>
        <el-button type="primary" @click="importCsv">导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { statusLabel } from "../labels";
import { useSession } from "../session";

interface StoreRow {
  id: string;
  store_code: string;
  name: string;
  address: string;
  contact_phone: string | null;
  status: string;
}

const session = useSession();
const canWrite = computed(() => session.permissions.includes("store.write"));
const rows = ref<StoreRow[]>([]);
const open = ref(false);
const importer = ref(false);
const csv = ref("编号,名称,地址,电话\n");
const importErrors = ref<{ row: number; store_code: string; message: string }[]>([]);
const form = reactive({ store_code: "", name: "", address: "", contact_phone: "", saas_store_id: "" });

async function load(): Promise<void> {
  const data = await api<{ items: StoreRow[] }>("/api/v1/stores");
  rows.value = data.items;
}

async function create(): Promise<void> {
  try {
    await api("/api/v1/stores", {
      method: "POST",
      body: JSON.stringify({
        store_code: form.store_code,
        name: form.name,
        address: form.address,
        contact_phone: form.contact_phone || undefined,
        saas_store_id: form.saas_store_id || undefined,
      }),
    });
    open.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

/** 成功的行写入门店，失败行留在弹窗里给人对。 */
async function importCsv(): Promise<void> {
  importErrors.value = [];
  try {
    const result = await api<{ created: { store_code: string }[]; errors: { row: number; store_code: string; message: string }[] }>(
      "/api/v1/stores/import",
      { method: "POST", body: JSON.stringify({ csv: csv.value }) },
    );
    importErrors.value = result.errors;
    ElMessage.success(`写入 ${result.created.length} 家，失败 ${result.errors.length} 行`);
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入失败");
  }
}

async function closeStore(id: string): Promise<void> {
  await api(`/api/v1/stores/${id}`, { method: "PATCH", body: JSON.stringify({ status: "closed" }) });
  await load();
}

onMounted(load);
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
