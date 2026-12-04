<template>
  <div>
    <div class="page-head">
      <div>
        <h2>订单查询</h2>
        <p class="desc">只查洗衣 SaaS 只读接口。平台单号和券码不能当条件。未配置接口时不会显示示例订单。</p>
      </div>
    </div>
    <section class="page-card">
      <el-form label-width="110px" class="form" @submit.prevent="search">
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
      <el-alert v-if="message" :title="message" type="info" show-icon :closable="false" class="hint-alert" />
      <el-descriptions v-if="order" :column="1" border class="result">
        <el-descriptions-item label="单号">{{ order.orderNo || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ order.statusName }}</el-descriptions-item>
        <el-descriptions-item label="金额">{{ order.amount || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="门店">{{ order.storeName || "不展示" }}</el-descriptions-item>
        <el-descriptions-item label="下单时间">{{ order.orderedAt || "—" }}</el-descriptions-item>
      </el-descriptions>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from "vue";
import { ElMessage } from "element-plus";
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

async function search(): Promise<void> {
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
    ElMessage.error(error instanceof Error ? error.message : "查询失败");
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.form { max-width: 560px; }
.hint-alert { margin-top: 12px; }
.result { margin-top: 16px; max-width: 560px; }
</style>
