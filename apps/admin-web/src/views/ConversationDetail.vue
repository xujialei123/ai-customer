<template>
  <div>
    <el-page-header @back="router.push('/conversations')" content="会话详情" />
    <el-descriptions v-if="detail" :column="2" border class="block">
      <el-descriptions-item label="客户">{{ detail.customer_name }}</el-descriptions-item>
      <el-descriptions-item label="平台">{{ platformLabel(detail.platform_code) }}</el-descriptions-item>
      <el-descriptions-item label="模式">{{ serviceModeLabel(detail.service_mode) }}</el-descriptions-item>
      <el-descriptions-item label="身份">{{ identityLabel(detail.identity_status) }}</el-descriptions-item>
      <el-descriptions-item label="重开策略">{{ reopenPolicyLabel(detail.reopen_policy) }}</el-descriptions-item>
      <el-descriptions-item label="生命周期">{{ lifecycleLabel(detail.lifecycle) }}</el-descriptions-item>
    </el-descriptions>
    <div v-if="detail?.lifecycle === 'open' && canClose" class="block">
      <el-button @click="close('resolved')">已解决并结束</el-button>
      <el-button @click="close('unresolved')">未解决并结束</el-button>
    </div>
    <el-table :data="messages" empty-text="没有记录">
      <el-table-column prop="seq" label="序号" width="80" />
      <el-table-column label="方向" width="80">
        <template #default="{ row }">{{ directionLabel(row.direction) }}</template>
      </el-table-column>
      <el-table-column label="发送方" width="140">
        <template #default="{ row }">{{ senderLabel(row.sender_type) }}</template>
      </el-table-column>
      <el-table-column label="内容" min-width="240">
        <template #default="{ row }">
          <el-image
            v-if="row.media_url"
            :src="row.media_url"
            :preview-src-list="[row.media_url]"
            style="width: 72px; height: 72px; border-radius: 6px"
            fit="cover"
          />
          <span v-if="row.content_text && row.content_text !== '【图片】'">{{ row.content_text }}</span>
          <span v-else-if="!row.media_url">{{ row.content_text || "—" }}</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { api } from "../api";
import {
  directionLabel,
  identityLabel,
  lifecycleLabel,
  platformLabel,
  reopenPolicyLabel,
  senderLabel,
  serviceModeLabel,
} from "../labels";
import { useSession } from "../session";

const route = useRoute();
const router = useRouter();
const session = useSession();
const canClose = computed(() => session.permissions.includes("conversation.close"));
const detail = ref<{
  customer_name: string;
  platform_code: string;
  service_mode: string;
  identity_status: string;
  reopen_policy: string;
  lifecycle: string;
} | null>(null);
const messages = ref<
  { seq: number; direction: string; sender_type: string; content_text: string | null; media_url?: string | null }[]
>([]);

async function load(): Promise<void> {
  const id = String(route.params.id);
  detail.value = await api(`/api/v1/conversations/${id}`);
  messages.value = (await api<{ items: typeof messages.value }>(`/api/v1/conversations/${id}/messages`)).items;
}

async function close(resolution: "resolved" | "unresolved"): Promise<void> {
  try {
    await api(`/api/v1/conversations/${String(route.params.id)}/close`, {
      method: "POST",
      body: JSON.stringify({ resolution }),
    });
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "结束失败");
  }
}

onMounted(load);
</script>

<style scoped>
.block { margin: 16px 0; }
</style>
