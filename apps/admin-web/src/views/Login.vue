<template>
  <div class="page">
    <div class="panel">
      <div class="brand">
        <span class="mark">AIC</span>
        <div>
          <h1>AI 客服工作台</h1>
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
      <p class="health">接口状态：{{ healthText }}</p>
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
const tenantCode = ref("");
const email = ref("");
const password = ref("");
const loading = ref(false);
const healthText = ref("正在检查");

/** 只允许站内相对路径，避免开放重定向。 */
function nextPath(): string {
  const raw = typeof route.query.next === "string" ? route.query.next : "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/dashboard";
}

onMounted(async () => {
  try {
    const health = await api<{ status: string; checks: Record<string, string> }>("/health");
    healthText.value = `${health.status}（数据库 ${health.checks.database}，Redis ${health.checks.redis}）`;
  } catch {
    healthText.value = "连不上 API";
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
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background:
    radial-gradient(circle at top left, #e8eef8 0, transparent 40%),
    linear-gradient(180deg, #f8fafc 0%, #eef2f7 100%);
}

.panel {
  width: min(420px, 100%);
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 28px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}

.brand {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 24px;
}

.mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  flex: 0 0 auto;
}

h1 {
  margin: 0;
  font-size: 22px;
}

.brand p {
  margin: 6px 0 0;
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
