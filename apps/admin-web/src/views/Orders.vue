<template>
  <div>
    <div class="page-head">
      <div>
        <h2>订单查询</h2>
        <p class="desc">使用洗衣单号或手机号查询订单进度。</p>
      </div>
    </div>
    <div class="order-layout">
    <section class="page-card">
      <h3>查询条件 <el-tag effect="plain" type="info">只读</el-tag></h3>
      <el-form label-position="top" class="form" @submit.prevent="search">
        <el-form-item label="查询方式">
          <el-select v-model="form.key">
            <el-option label="洗衣单号" value="laundry_order_no" />
            <el-option label="手机号" value="phone" />
            <el-option label="手机号加后四位" value="phone_and_suffix" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="form.key === 'laundry_order_no'" label="洗衣单号"><el-input v-model="form.order_no" /></el-form-item>
        <el-form-item v-else label="手机号"><el-input v-model="form.phone" /></el-form-item>
        <el-form-item v-if="form.key === 'phone_and_suffix'" label="单号后四位"><el-input v-model="form.order_no_suffix" /></el-form-item>
        <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
      </el-form>
    </section>
    <section class="page-card" v-loading="loading" aria-label="查询结果">
      <h3>查询结果</h3>
      <el-alert v-if="message" :title="message" :type="failed ? 'error' : 'info'" show-icon :closable="false" />
      <el-empty v-if="!order && !message && !loading" description="填写查询条件后查看订单详情" :image-size="72" />
      <el-descriptions v-if="order" :column="1" border class="result">
        <el-descriptions-item label="单号">{{ order.orderNo || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="状态"><el-tag effect="plain">{{ order.statusName }}</el-tag></el-descriptions-item>
        <el-descriptions-item label="金额">{{ order.amount || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="门店">{{ order.storeName || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="下单时间">{{ order.orderedAt || "—" }}</el-descriptions-item>
      </el-descriptions>
    </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from "vue";
import { api } from "../api";

const form = reactive({ key: "laundry_order_no", order_no: "", phone: "", order_no_suffix: "" });
const message = ref("");
const order = ref<{
  orderNo: string | null;
  statusName: string;
  amount: string | null;
  storeName: string | null;
  orderedAt: string | null;
} | null>(null);
const loading = ref(false);
const failed = ref(false);

async function search(): Promise<void> {
  if (loading.value) return;
  failed.value = false;
  message.value = "";
  order.value = null;
  loading.value = true;
  try {
    const result = await api<{ outcome: string; message?: string; order?: typeof order.value }>("/api/v1/orders/search", {
      method: "POST",
      body: JSON.stringify({
        key: form.key,
        order_no: form.order_no || undefined,
        phone: form.phone || undefined,
        order_no_suffix: form.order_no_suffix || undefined,
      }),
    });
    if (result.order) order.value = result.order;
    message.value = result.message || (result.outcome === "full" ? "已精确命中" : "只显示进度");
  } catch (error) {
    failed.value = true;
    message.value = error instanceof Error ? error.message : "查询失败，请重试";
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.order-layout { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: 16px; align-items: start; }
h3 { margin: 0 0 16px; display: flex; align-items: center; gap: 8px; }
.form .el-select { width: 100%; }
.result { margin-top: 16px; }
@media (max-width: 760px) { .order-layout { grid-template-columns: minmax(0, 1fr); } }
</style>
