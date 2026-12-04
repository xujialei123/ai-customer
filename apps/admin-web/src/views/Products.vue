<template>
  <div>
    <div class="page-head">
      <div>
        <h2>商品映射</h2>
        <p class="desc">新导入的映射停在待审核。通过之前，不能用来判断咨询属于哪家店。</p>
      </div>
      <div class="actions">
        <el-button :type="review === 'draft' ? 'primary' : 'default'" @click="load('draft')">待审核</el-button>
        <el-button :type="review === 'approved' ? 'primary' : 'default'" @click="load('approved')">已通过</el-button>
        <el-button v-if="canWrite" @click="importer = true">批量导入</el-button>
      </div>
    </div>
    <section class="page-card">
    <el-table :data="rows" empty-text="没有记录">
      <el-table-column label="平台" width="100">
        <template #default="{ row }">{{ platformName(row.platform_code) }}</template>
      </el-table-column>
      <el-table-column prop="account_name" label="平台账号" width="140" />
      <el-table-column prop="name" label="商品" />
      <el-table-column prop="external_product_id" label="平台商品号" />
      <el-table-column prop="store_name" label="门店" />
      <el-table-column label="审核" width="120">
        <template #default="{ row }">{{ reviewName(row.review_status) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="120">
        <template #default="{ row }">
          <el-button v-if="canApprove && row.review_status === 'draft'" link @click="approve(row.id)">通过</el-button>
        </template>
      </el-table-column>
    </el-table>
    </section>
    <el-dialog v-model="importer" title="导入商品映射" width="640px">
      <p>第一行写表头：平台账号,平台商品号,商品名称,门店编号。导入后仍是待审核。</p>
      <el-input v-model="csv" type="textarea" :rows="8" placeholder="平台账号,平台商品号,商品名称,门店编号" />
      <el-table v-if="importErrors.length" :data="importErrors">
        <el-table-column prop="row" label="行" width="80" />
        <el-table-column prop="external_product_id" label="平台商品号" width="160" />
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
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

interface ProductRow {
  id: string;
  platform_code: string;
  account_name: string;
  name: string;
  external_product_id: string;
  store_name: string | null;
  review_status: string;
}

const session = useSession();
const canWrite = computed(() => session.permissions.includes("product.write"));
const canApprove = computed(() => session.permissions.includes("product.approve"));
const review = ref("draft");
const rows = ref<ProductRow[]>([]);
const importer = ref(false);
const csv = ref("平台账号,平台商品号,商品名称,门店编号\n");
const importErrors = ref<{ row: number; external_product_id: string; message: string }[]>([]);

/** 待审核是默认清单。切换时用点击传入的状态，避免还在请求上一个清单。 */
async function load(next?: unknown): Promise<void> {
  const status = typeof next === "string" ? next : review.value;
  review.value = status;
  const data = await api<{ items: ProductRow[] }>(`/api/v1/platform-products?review_status=${status}`);
  rows.value = data.items;
}

/** 成功的行写成草稿，失败行留在弹窗里。 */
async function importCsv(): Promise<void> {
  importErrors.value = [];
  try {
    const result = await api<{ created: { external_product_id: string }[]; errors: { row: number; external_product_id: string; message: string }[] }>(
      "/api/v1/platform-products/import",
      { method: "POST", body: JSON.stringify({ csv: csv.value }) },
    );
    importErrors.value = result.errors;
    ElMessage.success(`写入 ${result.created.length} 条草稿，失败 ${result.errors.length} 行`);
    await load("draft");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入失败");
  }
}

/** 通过后这条映射才参与门店判断，并从待审核清单里离开。 */
async function approve(id: string): Promise<void> {
  try {
    await api(`/api/v1/platform-products/${id}/approve`, { method: "POST" });
    await load(review.value);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "审核失败");
  }
}

function platformName(code: string): string {
  if (code === "meituan") return "美团";
  if (code === "douyin") return "抖音";
  return code;
}

function reviewName(status: string): string {
  if (status === "draft") return "待审核";
  if (status === "approved") return "已通过";
  if (status === "rejected") return "已驳回";
  return status;
}

onMounted(() => load("draft"));
</script>

<style scoped>
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
</style>

