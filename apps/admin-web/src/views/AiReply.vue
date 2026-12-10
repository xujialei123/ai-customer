<template>
  <div>
    <div class="page-head">
      <div>
        <h2>自动回复</h2>
        <p class="desc">
          设置接待范围，并选择由 AI 生成建议或自动发送。
        </p>
      </div>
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
          <strong>建议先白名单自测</strong>
          <span>选「仅白名单」，昵称与经营宝/来客列表一致。名单外不入库、不回复、不转人工。</span>
        </li>
        <li>
          <strong>全部客户</strong>
          <span>选「全部客户」后，入库与 AI 接待不再看名单；自动发送规则与白名单相同，仍须打开下方开关才会代发。</span>
        </li>
        <li>
          <strong>平台自动发送</strong>
          <span>开启后，范围内 AI 会话可创建发送任务，由边端在平台点发送。完整说明见 <router-link to="/guide">使用引导</router-link>。</span>
        </li>
      </ol>
    </section>

    <section class="page-card">
      <h3 class="section-title">接待范围</h3>
      <el-radio-group v-model="audience">
        <el-radio value="whitelist">仅白名单</el-radio>
        <el-radio value="all">全部客户</el-radio>
      </el-radio-group>
      <el-input
        v-model="namesText"
        class="names"
        type="textarea"
        :rows="8"
        placeholder="一行一个昵称。仅白名单时生效。"
        :disabled="audience !== 'whitelist'"
      />
      <div class="auto-send">
        <h3 class="section-title">平台发送</h3>
        <el-switch
          v-model="autoSendEnabled"
          :disabled="!canWrite"
          active-text="平台自动发送"
          inactive-text="仅生成建议"
        />
        <p class="hint">
          开启后，当前受众范围内的 AI 会话可创建发送任务并由边端点发送（白名单或全部客户规则相同）。默认关闭。
        </p>
      </div>
      <el-button v-if="canWrite" type="primary" @click="save">保存</el-button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { api } from "../api";
import { useSession } from "../session";

type AiReplySettings = {
  audience: "all" | "whitelist";
  names: string[];
  auto_send_enabled: boolean;
};

const session = useSession();
const canWrite = computed(() => session.permissions.includes("config.write"));
const audience = ref<"all" | "whitelist">("whitelist");
const namesText = ref("");
const autoSendEnabled = ref(false);
const guideOpen = ref(true);

/** 打开页面时读当前范围、名单和自动发送闸门。没配过时接口按白名单、发送关返回。 */
async function load(): Promise<void> {
  const result = await api<AiReplySettings>("/api/v1/settings/ai-reply");
  audience.value = result.audience;
  namesText.value = result.names.join("\n");
  autoSendEnabled.value = result.auto_send_enabled === true;
}

/** 保存范围与闸门。一行一个昵称；自动发送与受众独立保存。 */
async function save(): Promise<void> {
  try {
    const names = namesText.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const result = await api<AiReplySettings>("/api/v1/settings/ai-reply", {
      method: "PUT",
      body: JSON.stringify({
        audience: audience.value,
        names,
        auto_send_enabled: autoSendEnabled.value,
      }),
    });
    audience.value = result.audience;
    namesText.value = result.names.join("\n");
    autoSendEnabled.value = result.auto_send_enabled === true;
    const sendNote = result.auto_send_enabled ? "，已开平台自动发送" : "，平台自动发送关闭";
    ElMessage.success(
      (result.audience === "all" ? "已改为全部客户" : "已保存白名单") + sendNote,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}

onMounted(() => {
  void load().catch((error: unknown) => {
    ElMessage.error(error instanceof Error ? error.message : "读取失败");
  });
});
</script>

<style scoped>
.names { display: block; max-width: 480px; margin: 16px 0; }
.auto-send { margin: 0 0 16px; max-width: 520px; }
.hint { margin: 8px 0 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.5; }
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
.guide-steps li { margin: 0.65rem 0; }
.guide-steps li strong {
  display: block;
  margin-bottom: 0.15rem;
  color: #101828;
}
.guide-steps li span { font-size: 13px; }
</style>
