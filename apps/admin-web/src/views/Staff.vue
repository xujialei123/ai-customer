<template>
  <div>
    <div class="page-head">
      <div>
        <h2>业务人员</h2>
        <p class="desc">这里只登记开发业务员。他们不能登录客服系统。</p>
      </div>
      <el-button v-if="canWrite" type="primary" @click="open = true">新建</el-button>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="没有记录">
      <el-table-column prop="name" label="姓名" />
      <el-table-column prop="phone" label="电话" />
      <el-table-column label="状态">
        <template #default="{ row }">{{ statusLabel(row.status) }}</template>
      </el-table-column>
    </el-table>
    </section>
    <el-dialog v-model="open" title="新建业务人员" width="420px">
      <el-form label-width="70px">
        <el-form-item label="姓名"><el-input v-model="name" /></el-form-item>
        <el-form-item label="电话"><el-input v-model="phone" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="open = false">取消</el-button>
        <el-button type="primary" @click="create">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { statusLabel } from "../labels";
import { useSession } from "../session";

const session = useSession();
const canWrite = computed(() => session.permissions.includes("store.write"));
const rows = ref<{ name: string; phone: string | null; status: string }[]>([]);
const open = ref(false);
const name = ref("");
const phone = ref("");

async function load(): Promise<void> {
  rows.value = (await api<{ items: typeof rows.value }>("/api/v1/sales-staff")).items;
}

async function create(): Promise<void> {
  try {
    await api("/api/v1/sales-staff", { method: "POST", body: JSON.stringify({ name: name.value, phone: phone.value || undefined }) });
    open.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

onMounted(load);
</script>

