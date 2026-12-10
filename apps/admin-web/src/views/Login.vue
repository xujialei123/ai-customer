<template>
  <div class="page">
    <div class="panel">
      <div class="brand">
        <img class="mark" :src="brandLogo" alt="" />
        <div>
          <span class="brand-name">AI Customer</span>
          <h1>登录客服工作台</h1>
        </div>
      </div>
      <el-form class="form" label-position="top" @submit.prevent="submit">
        <el-form-item label="租户代码">
          <el-input v-model="tenantCode" size="large" placeholder="现有账号可留空" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="email" size="large" autocomplete="username" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="password" size="large" type="password" show-password autocomplete="current-password" />
        </el-form-item>
        <el-button type="primary" size="large" native-type="submit" :loading="loading" class="submit">登录</el-button>
      </el-form>
      <p v-if="unreachable" class="health" role="status">暂时无法连接服务，请检查网络后重试。</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { api, saveSession } from "../api";

const router = useRouter();
const route = useRoute();
const brandLogo = `${import.meta.env.BASE_URL}ai-customer.svg`;
const tenantCode = ref("");
const email = ref("");
const password = ref("");
const loading = ref(false);
const unreachable = ref(false);

/** 只允许站内相对路径，避免开放重定向。 */
function nextPath(): string {
  const raw = typeof route.query.next === "string" ? route.query.next : "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/dashboard";
}

onMounted(async () => {
  try {
    await api("/health");
  } catch {
    unreachable.value = true;
  }
});

async function submit(): Promise<void> {
  loading.value = true;
  try {
    const result = await api<{ access_token: string; refresh_token: string }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({
        tenant_code: tenantCode.value.trim() || undefined,
        email: email.value,
        password: password.value,
      }),
    });
    saveSession(result.access_token, result.refresh_token);
    await router.push(nextPath());
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "登录失败");
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.page {
  height: 100dvh;
  overflow: auto;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--bg-page);
}

.panel {
  width: min(420px, 100%);
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: clamp(20px, 5vw, 32px);
}

.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 24px;
}

.mark {
  width: 48px;
  height: 48px;
  flex: 0 0 auto;
}

h1 {
  margin: 0;
  font-size: 22px;
}

.brand-name {
  display: block;
  color: var(--text-secondary);
  font-size: 13px;
}

.submit {
  width: 100%;
  margin-top: 4px;
}

.health {
  margin: 16px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
}
</style>
