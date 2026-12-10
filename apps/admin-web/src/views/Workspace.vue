<template>
  <div class="workspace" :class="{ 'show-thread': mobilePane === 'thread' }">
    <aside class="queue">
      <div class="presence-bar">
        <span>状态</span>
        <el-radio-group v-model="presence" size="small" @change="setPresence">
          <el-radio-button value="online">在线</el-radio-button>
          <el-radio-button value="busy">忙碌</el-radio-button>
          <el-radio-button value="offline">离线</el-radio-button>
        </el-radio-group>
      </div>
      <el-radio-group v-model="scope" class="scope-group" size="small" @change="loadQueue">
        <el-radio-button value="pending">待接管</el-radio-button>
        <el-radio-button value="mine">我的</el-radio-button>
        <el-radio-button value="ai">AI 接待</el-radio-button>
        <el-radio-button value="open">进行中</el-radio-button>
      </el-radio-group>
      <el-input v-model="queueSearch" aria-label="搜索当前会话队列" placeholder="搜索当前队列" clearable />
      <p v-if="visibleQueue.length === 0" class="empty">{{ queueSearch.trim() ? "没有匹配的会话" : "当前没有这类会话" }}</p>
      <button v-for="item in visibleQueue" :key="item.id" class="item" :class="{ active: item.id === selectedId }" @click="openConversation(item.id)">
        <strong>{{ item.customer_name }}</strong>
        <span>{{ platformName(item.platform_code) }} · {{ modeName(item.service_mode) }}</span>
        <span v-if="item.identity_status !== 'confirmed'">身份未确认</span>
        <span class="summary">{{ item.summary_text || "还没有摘要" }}</span>
      </button>
    </aside>
    <section class="thread">
      <div class="thread-head mobile-only">
        <el-button text type="primary" @click="backToQueue">← 队列</el-button>
        <div class="thread-head-meta" v-if="detail">
          <strong>{{ detail.customer_name }}</strong>
          <span>{{ platformName(detail.platform_code) }} · {{ modeName(detail.service_mode) }}</span>
        </div>
      </div>
      <p v-if="!selectedId" class="empty desktop-only">选择左侧会话</p>
      <template v-else>
        <div v-if="compactDetails && detail" class="compact-details-bar">
          <el-button size="small" @click="detailsOpen = true">客户资料与操作</el-button>
        </div>
        <div ref="messagesEl" class="messages">
          <p v-if="messages.length === 0" class="empty">没有记录</p>
          <div v-for="item in messages" :key="item.id" class="bubble" :class="item.direction">
            <span class="who">
              <time v-if="item.received_at" class="when">{{ formatMessageTime(item.received_at) }}</time>
              {{ senderName(item.sender_type) }}
            </span>
            <el-image
              v-if="item.media_url"
              class="bubble-image"
              :src="item.media_url"
              :preview-src-list="[item.media_url]"
              fit="cover"
              hide-on-click-modal
            >
              <template #error>
                <div class="bubble-image-error">图片无法加载（链接可能已失效）</div>
              </template>
            </el-image>
            <p v-if="bubbleText(item)">{{ bubbleText(item) }}</p>
            <p v-else-if="!item.media_url" class="empty">（无文字）</p>
            <span v-if="item.direction === 'out'" class="status">{{ deliveryName(item.delivery_status) }}</span>
          </div>
        </div>
        <div class="thread-footer">
          <div class="thread-tools">
            <p v-if="detail?.service_mode === 'ai' && detail?.suggestion?.suggestion_text" class="suggestion">
              {{ detail.suggestion.status === "handover" ? "需人工确认" : "建议" }}：{{ detail.suggestion.suggestion_text }}
              这句只在工作台显示，不会发到美团或抖音。
              <span v-if="detail.suggestion.would_auto_send">若以后打开自动发送，这句会被准备发出，现在不会。</span>
              <span v-else>这条不会进入自动发送。</span>
              <span v-if="detail.suggestion.adopted === true">已记为会采用。</span>
              <span v-else-if="detail.suggestion.adopted === false">已记为不采用。</span>
              <span v-if="detail.suggestion.price_flagged">已标记报价有误。</span>
            </p>
            <div v-if="detail?.service_mode === 'ai' && detail?.suggestion && canReply" class="suggestion-actions">
              <el-button size="small" @click="reviewSuggestion(true, false)">会采用</el-button>
              <el-button size="small" @click="reviewSuggestion(false, false)">不采用</el-button>
              <el-button size="small" @click="reviewSuggestion(false, true)">报价有误</el-button>
            </div>
            <p v-if="escalationText" class="block-reason">{{ escalationText }}</p>
            <p v-if="detail?.identity_status !== 'confirmed'" class="block-reason mobile-only">身份未确认，不能自动查单或自动回复。</p>
            <div class="actions mobile-actions">
              <el-button v-if="canClaim" type="primary" @click="claim">接管</el-button>
              <el-button v-if="detail?.lifecycle === 'open' && canClose" @click="close('resolved')">已解决</el-button>
              <el-button v-if="detail?.lifecycle === 'open' && canClose" @click="close('unresolved')">未解决</el-button>
              <el-button v-if="canHandBack" text type="primary" @click="moreOpen = !moreOpen">{{ moreOpen ? "收起" : "更多" }}</el-button>
            </div>
            <div v-if="canHandBack && moreOpen" class="handback mobile-only">
              <el-input v-model="returnNote" placeholder="交还原因。投诉、退款、赔偿、损坏、丢失要填写" />
              <div class="handback-row">
                <el-button @click="handBack">交还 AI</el-button>
                <el-select v-model="targetUserId" placeholder="转交给" class="transfer-select">
                  <el-option v-for="user in agents" :key="user.id" :label="user.name" :value="user.id" />
                </el-select>
                <el-button :disabled="!targetUserId" @click="transfer">转交</el-button>
              </div>
            </div>
          </div>
          <p v-if="detail?.send_block" class="block-reason composer-block">{{ detail.send_block }}。平台页面不会自动点发送。</p>
          <div v-else-if="detail" class="composer">
            <el-input v-model="draft" type="textarea" :rows="2" placeholder="回复客户。边端会在原平台点发送。" />
            <el-button type="primary" :disabled="!canReply" class="send-btn" @click="send">发送</el-button>
          </div>
        </div>
      </template>
    </section>
    <component
      :is="compactDetails ? ElDrawer : 'aside'"
      v-bind="compactDetails ? { modelValue: detailsOpen, title: '客户资料与操作', size: 'min(420px, 96vw)' } : { class: 'side' }"
      @update:model-value="detailsOpen = $event"
    >
      <template v-if="detail">
        <h3>{{ detail.customer_name }}</h3>
        <p>{{ platformName(detail.platform_code) }} · {{ modeName(detail.service_mode) }}</p>
        <p v-if="detail.identity_status !== 'confirmed'">身份未确认，不能自动查单或自动回复。</p>
        <p v-if="escalationText" class="block-reason">{{ escalationText }}</p>
        <div class="actions">
          <el-button v-if="canClaim" type="primary" @click="claim">接管</el-button>
          <el-button v-if="detail.lifecycle === 'open' && canClose" @click="close('resolved')">已解决</el-button>
          <el-button v-if="detail.lifecycle === 'open' && canClose" @click="close('unresolved')">未解决</el-button>
          <template v-if="canHandBack">
            <el-input v-model="returnNote" placeholder="交还原因。投诉、退款、赔偿、损坏、丢失要填写" />
            <el-button @click="handBack">交还 AI</el-button>
            <el-select v-model="targetUserId" placeholder="转交给" style="width: 160px">
              <el-option v-for="user in agents" :key="user.id" :label="user.name" :value="user.id" />
            </el-select>
            <el-button :disabled="!targetUserId" @click="transfer">转交</el-button>
          </template>
        </div>
        <template v-if="detail.identity_status === 'confirmed'">
          <h4>订单</h4>
          <el-input v-model="orderNo" placeholder="洗衣单号" />
          <el-button @click="searchOrder">查询</el-button>
          <p v-if="orderMessage">{{ orderMessage }}</p>
          <p v-if="order">{{ order.statusName }}</p>
        </template>
      </template>
      <p v-else class="empty">还没有客户</p>
    </component>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import { connectWorkspaceSocket } from "../realtime";
import { ElDrawer, ElMessage } from "element-plus";
import { api } from "../api";
import {
  deliveryLabel,
  platformLabel as platformName,
  senderLabel as senderName,
  serviceModeLabel as modeName,
} from "../labels";
import { useSession } from "../session";

interface QueueItem {
  id: string;
  customer_name: string;
  platform_code: string;
  service_mode: string;
  identity_status: string;
  summary_text: string | null;
}
interface Detail extends QueueItem {
  lifecycle: string;
  send_block: string | null;
  assignee_user_id: string | null;
  suggestion: { status: string; reason: string; suggestion_text: string | null; would_auto_send: boolean; adopted: boolean | null; price_flagged: boolean } | null;
  escalation: "none" | "waiting_notice" | "waiting_severe" | "response_timeout";
}
interface ChatMessage {
  id: string;
  direction: string;
  sender_type: string;
  message_type?: string;
  content_text: string | null;
  media_url?: string | null;
  delivery_status: string;
  received_at?: string;
}

const route = useRoute();
const session = useSession();
const scope = ref("pending");
const presence = ref<"online" | "busy" | "offline">("offline");
const queue = ref<QueueItem[]>([]);
const queueSearch = ref("");
const visibleQueue = computed(() => {
  const query = queueSearch.value.trim().toLowerCase();
  return query ? queue.value.filter((item) =>
    [item.customer_name, item.summary_text, platformName(item.platform_code)]
      .some((value) => value?.toLowerCase().includes(query)),
  ) : queue.value;
});
const selectedId = ref("");
const detailsBreakpoint = window.matchMedia("(max-width: 1279px)");
const compactDetails = ref(detailsBreakpoint.matches);
const detailsOpen = ref(false);

function syncDetailsLayout(event: MediaQueryListEvent): void {
  compactDetails.value = event.matches;
  detailsOpen.value = false;
}

onMounted(() => detailsBreakpoint.addEventListener("change", syncDetailsLayout));
onUnmounted(() => detailsBreakpoint.removeEventListener("change", syncDetailsLayout));
/** 小屏：队列 / 会话 二选一全屏，避免三栏挤在一起看不全。 */
const mobilePane = ref<"queue" | "thread">("queue");
const detail = ref<Detail | null>(null);
const messages = ref<ChatMessage[]>([]);
/** 消息列表容器。打开会话、接管、发送后滚到最新。 */
const messagesEl = ref<HTMLElement | null>(null);
const draft = ref("");
const orderNo = ref("");
const orderMessage = ref("");
const order = ref<{ statusName: string } | null>(null);
const canReply = computed(() => session.permissions.includes("conversation.reply"));
const canClose = computed(() => session.permissions.includes("conversation.close"));
const canClaim = computed(() => canReply.value && detail.value && (detail.value.service_mode === "ai" || detail.value.service_mode === "pending_human"));
const canHandBack = computed(() => canReply.value && detail.value?.lifecycle === "open" && detail.value.service_mode === "human" && (detail.value.send_block === null || canClose.value));
const escalationText = computed(() => {
  if (detail.value?.escalation === "waiting_notice") return "待接管已超过 3 分钟。";
  if (detail.value?.escalation === "waiting_severe") return "待接管已超过 10 分钟，需要主管处理。会话不会被自动抢走。";
  if (detail.value?.escalation === "response_timeout") return "客户消息已超过 5 分钟没有人工回复。会话仍留在当前处理人。";
  return "";
});
const agents = ref<{ id: string; name: string }[]>([]);
const targetUserId = ref("");
const returnNote = ref("");
/** 小屏交还/转交默认收起，避免把发送框顶出可视区。 */
const moreOpen = ref(false);

const realtime = connectWorkspaceSocket({
  onMessage(body) {
    const event = body as { type?: string; conversation_id?: string };
    if (event.type !== "conversation.event" || !event.conversation_id) return;
    if (event.conversation_id === selectedId.value) void select(event.conversation_id);
    void loadQueue();
  },
});

/**
 * 按左侧范围重拉队列。待接管按最早进线排，方便先处理等得久的。
 * 单选切换时用事件里的新值，避免界面已经切到 AI、请求却还在拉待接管。
 */
async function loadQueue(next?: unknown): Promise<void> {
  const current = typeof next === "string" ? next : scope.value;
  queue.value = (await api<{ items: QueueItem[] }>(`/api/v1/conversations?scope=${current}`)).items;
}

/** 影子对照。只改这条建议的标记，不创建待发送。 */
async function reviewSuggestion(adopted: boolean, priceError: boolean): Promise<void> {
  if (!selectedId.value) return;
  await api(`/api/v1/conversations/${selectedId.value}/suggestions/review`, {
    method: "POST",
    body: JSON.stringify({ adopted, price_error: priceError }),
  });
  await select(selectedId.value);
}
async function openConversation(id: string): Promise<void> {
  moreOpen.value = false;
  mobilePane.value = "thread";
  await select(id);
}

function backToQueue(): void {
  mobilePane.value = "queue";
  moreOpen.value = false;
}

async function select(id: string): Promise<void> {
  selectedId.value = id;
  realtime.subscribe(id);
  order.value = null;
  orderMessage.value = "";
  orderNo.value = "";
  // 先拉详情与消息。人工/待接管模式不自动跑建议，避免盖住真实聊天还弹出「需人工确认」。
  const [nextDetail, nextMessages] = await Promise.all([
    api<Detail>(`/api/v1/conversations/${id}`),
    api<{ items: ChatMessage[] }>(`/api/v1/conversations/${id}/messages`),
  ]);
  if (selectedId.value !== id) return;
  detail.value = nextDetail;
  messages.value = nextMessages.items;
  await scrollMessagesToBottom();
  if (nextDetail.service_mode === "ai") {
    await api(`/api/v1/conversations/${id}/suggestions`, { method: "POST" }).catch(() => null);
    if (selectedId.value !== id) return;
    detail.value = await api<Detail>(`/api/v1/conversations/${id}`);
    // 建议区高度变化后，再贴一次底，避免最新气泡被挡住。
    await scrollMessagesToBottom();
  }
  if (agents.value.length === 0 && session.permissions.includes("user.read")) {
    const listed = await api<{ items: { id: string; name: string; status: string }[] }>("/api/v1/users?status=active");
    agents.value = listed.items.filter((user) => user.id !== session.me?.id && user.status === "active");
  }
}

/** 消息列表滚到最新一条。接管、打开会话、发送后都会用。 */
async function scrollMessagesToBottom(): Promise<void> {
  await nextTick();
  const el = messagesEl.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  requestAnimationFrame(() => {
    if (messagesEl.value) messagesEl.value.scrollTop = messagesEl.value.scrollHeight;
  });
}

/** 客服自己切状态。工时只信状态日志，断线不会在这里自动改。 */
async function setPresence(next?: unknown): Promise<void> {
  const value = typeof next === "string" ? next : presence.value;
  if (value !== "online" && value !== "busy" && value !== "offline") return;
  try {
    const result = await api<{ presence: "online" | "busy" | "offline" }>("/api/v1/agent/presence", {
      method: "POST",
      body: JSON.stringify({ presence: value }),
    });
    presence.value = result.presence;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "状态更新失败");
  }
}

async function loadPresence(): Promise<void> {
  if (!canReply.value) return;
  try {
    const result = await api<{ presence: "online" | "busy" | "offline" }>("/api/v1/agent/presence");
    presence.value = result.presence;
  } catch {
    // 没有权限或未登录时保持离线显示
  }
}

/** 接管当前会话。成功后刷新队列，它会从待接管挪到我的。 */
async function claim(): Promise<void> {
  if (!selectedId.value) return;
  try {
    await api(`/api/v1/conversations/${selectedId.value}/claim`, { method: "POST" });
    moreOpen.value = false;
    await select(selectedId.value);
    await loadQueue();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "接管失败");
  }
}

/** 交还后模式回到 AI。原来那条顾客消息不会再生成可发送回复。 */
async function handBack(): Promise<void> {
  if (!selectedId.value) return;
  try {
    await api(`/api/v1/conversations/${selectedId.value}/return-to-ai`, {
      method: "POST",
      body: JSON.stringify({ note: returnNote.value }),
    });
    returnNote.value = "";
    await select(selectedId.value);
    await loadQueue();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "交还失败");
  }
}

/** 转交后当前账号不能再发。不创建出站。 */
async function transfer(): Promise<void> {
  if (!selectedId.value || !targetUserId.value) return;
  try {
    await api(`/api/v1/conversations/${selectedId.value}/transfer`, {
      method: "POST",
      body: JSON.stringify({ user_id: targetUserId.value }),
    });
    targetUserId.value = "";
    await select(selectedId.value);
    await loadQueue();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "转交失败");
  }
}

/**
 * 幂等键。HTTP / 企微 WebView 不是安全上下文，crypto.randomUUID 常不存在。
 */
function newIdempotencyKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  if (c && typeof c.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 发出人工回复。每次用新的幂等键，状态停在待发送，平台上还没点发送。 */
async function send(): Promise<void> {
  if (!selectedId.value || !draft.value.trim()) return;
  const key = newIdempotencyKey();
  try {
    await api(`/api/v1/conversations/${selectedId.value}/messages`, {
      method: "POST",
      headers: { "idempotency-key": key },
      body: JSON.stringify({ text: draft.value.trim() }),
    });
    draft.value = "";
    await select(selectedId.value);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发送失败");
  }
}

/** 结束会话。已解决下次可回 AI，未解决下次仍等人工。 */
async function close(resolution: "resolved" | "unresolved"): Promise<void> {
  if (!selectedId.value) return;
  try {
    await api(`/api/v1/conversations/${selectedId.value}/close`, {
      method: "POST",
      body: JSON.stringify({ resolution }),
    });
    await select(selectedId.value);
    await loadQueue();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "结束失败");
  }
}

/** 用洗衣单号查订单，必须挂在当前会话上，避免脱离接待随便查客户订单。 */
async function searchOrder(): Promise<void> {
  order.value = null;
  orderMessage.value = "";
  if (!selectedId.value || !orderNo.value.trim()) return;
  try {
    const result = await api<{ outcome: string; message?: string; order?: { statusName: string } }>("/api/v1/orders/search", {
      method: "POST",
      body: JSON.stringify({
        key: "laundry_order_no",
        order_no: orderNo.value.trim(),
        conversation_id: selectedId.value,
      }),
    });
    order.value = result.order ?? null;
    orderMessage.value = result.message || "";
  } catch (error) {
    orderMessage.value = error instanceof Error ? error.message : "未能查询";
  }
}

/** 消息时间：当天只显示时分，跨天带月日。 */
function formatMessageTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const now = new Date();
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  const sameDay =
    at.getFullYear() === now.getFullYear()
    && at.getMonth() === now.getMonth()
    && at.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const month = String(at.getMonth() + 1).padStart(2, "0");
  const day = String(at.getDate()).padStart(2, "0");
  if (at.getFullYear() === now.getFullYear()) return `${month}-${day} ${hh}:${mm}`;
  return `${at.getFullYear()}-${month}-${day} ${hh}:${mm}`;
}

/** 有图时占位「【图片】」不必再重复显示。 */
function bubbleText(item: ChatMessage): string {
  const text = (item.content_text ?? "").trim();
  if (!text) return "";
  if (item.media_url && (text === "【图片】" || text === "[图片]")) return "";
  return text;
}

const deliveryName = deliveryLabel;

/** 企微等深链：/workspace?conversation=id。会话可能在「我的」而不在「待接管」。 */
async function openFromQuery(): Promise<void> {
  const id = typeof route.query.conversation === "string" ? route.query.conversation.trim() : "";
  if (!id) return;
  try {
    moreOpen.value = false;
    mobilePane.value = "thread";
    await select(id);
    if (detail.value?.service_mode === "pending_human") {
      scope.value = "pending";
    } else if (detail.value?.service_mode === "human") {
      scope.value = "mine";
    } else if (detail.value?.service_mode === "ai") {
      scope.value = "ai";
    } else {
      scope.value = "open";
    }
    await loadQueue();
  } catch {
    ElMessage.warning("链接中的会话打不开，请从左侧队列选择");
  }
}

onMounted(async () => {
  await loadPresence();
  await loadQueue();
  await openFromQuery();
});
onUnmounted(() => realtime.close());
</script>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: clamp(220px, 21vw, 280px) minmax(0, 1fr) clamp(230px, 22vw, 290px);
  gap: 0;
  height: 100%;
  min-height: 0;
  background: var(--bg-page);
  border-top: 1px solid var(--border);
}
.presence-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--text-secondary);
  flex-wrap: wrap;
}
.scope-group {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  margin-bottom: 8px;
}
.queue,
.side,
.thread {
  min-height: 0;
  background: var(--bg-surface);
  padding: 16px;
}
.queue,
.side {
  overflow: auto;
  scrollbar-width: thin;
  border-right: 1px solid var(--border);
}
.side {
  border-right: 0;
  border-left: 1px solid var(--border);
}
.thread {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.thread-head {
  display: none;
}
.thread-footer {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-surface);
}
.thread-tools {
  flex: 0 1 auto;
  min-height: 0;
  overflow: auto;
  max-height: 36%;
}
.composer-block {
  margin: 8px 0 0;
}
.mobile-only {
  display: none;
}
.item {
  display: flex;
  flex-direction: column;
  width: 100%;
  text-align: left;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
  padding: 10px 4px;
  cursor: pointer;
}
.item.active {
  background: var(--accent-soft);
}
.summary,
.empty,
.block-reason {
  color: var(--text-secondary);
}
.suggestion {
  margin: 8px 0;
  padding: 10px 12px;
  background: #f8fafc;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.suggestion-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.messages {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
  padding-right: 4px;
  -webkit-overflow-scrolling: touch;
}
.bubble {
  margin: 8px 0;
  max-width: 80%;
}
.bubble p {
  margin: 4px 0;
  white-space: pre-wrap;
  word-break: break-word;
}
.bubble-image {
  display: block;
  width: min(220px, 70vw);
  max-height: 280px;
  margin: 6px 0;
  border-radius: 8px;
  overflow: hidden;
  background: #f1f5f9;
  cursor: zoom-in;
}
.bubble-image :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.bubble-image-error {
  padding: 16px 12px;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
}
.bubble.out {
  margin-left: auto;
  text-align: right;
}
.bubble.out .bubble-image {
  margin-left: auto;
}
.who,
.status {
  font-size: 12px;
  color: var(--text-secondary);
}
.when {
  margin-right: 6px;
  font-variant-numeric: tabular-nums;
}
.composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0;
}
.mobile-actions {
  display: none;
}
.handback {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 8px;
}
.handback-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.transfer-select {
  min-width: 140px;
  flex: 1;
}

.compact-details-bar { display: flex; justify-content: flex-end; padding-bottom: 8px; }

@media (min-width: 901px) and (max-width: 1279px) {
  .workspace { grid-template-columns: 220px minmax(0, 1fr); }
}

@media (max-width: 900px) {
  .workspace {
    grid-template-columns: 1fr;
    position: relative;
  }
  .desktop-only {
    display: none !important;
  }
  .mobile-only {
    display: block;
  }
  .handback.mobile-only {
    display: flex;
  }
  .mobile-actions {
    display: flex;
    margin: 8px 0;
  }
  .queue,
  .thread {
    grid-column: 1;
    grid-row: 1;
    height: 100%;
    padding: 12px;
  }
  .queue {
    display: flex;
    flex-direction: column;
  }
  .thread {
    display: none;
  }
  .workspace.show-thread .queue {
    display: none;
  }
  .workspace.show-thread .thread {
    display: flex;
  }
  .thread-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 8px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--border);
  }
  .thread-head-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    font-size: 12px;
    color: var(--text-secondary);
  }
  .thread-head-meta strong {
    color: var(--text-primary);
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bubble {
    max-width: 92%;
  }
  .composer {
    flex-shrink: 0;
    padding-bottom: max(8px, env(safe-area-inset-bottom));
  }
  .send-btn {
    width: 100%;
    min-height: 40px;
  }
  .scope-group :deep(.el-radio-button__inner) {
    padding: 8px 10px;
  }
}
</style>
