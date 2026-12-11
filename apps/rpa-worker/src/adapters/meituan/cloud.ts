/**
 * 把读到的美团消息交给云端。
 * 没配令牌时只巡检。租约没续上时不入库，避免两台电脑各写一份。
 */
import { hostname } from "node:os";
import { EDGE_CONTRACT_VERSION, SELECTOR_PACK_VERSION, type AiReplyAudience } from "@aic/contracts";
import type { IngressDraft } from "./transcript";

export interface RecordingDirective {
  session_id: string;
  platform_code: string;
  platform_name: string;
  slot_key: string;
  slot_label: string;
  instruction: string;
  required: boolean;
  url_patterns: string[];
}

export interface ProbeDirective {
  pack_id: string;
  platform_code: string;
  url_patterns: string[];
  checklist: { key: string; css: string; required: boolean }[];
}

export interface RecordedPackView {
  pack_id: string;
  platform_code: string;
  platform_name: string;
  version_no: number;
  url_patterns: string[];
  document: import("@aic/contracts").SelectorPackDocument;
  account_id: string;
  lease_held: boolean;
}

export interface CloudView {
  meituanAccountId: string;
  douyinAccountId: string;
  audience: AiReplyAudience;
  names: string[];
  meituanLeaseHeld: boolean;
  douyinLeaseHeld: boolean;
  autoSend: boolean;
  recording: RecordingDirective | null;
  probe: ProbeDirective | null;
  recordedPacks: RecordedPackView[];
  /** 心跳返回的全部平台账号，用于录制平台租约。 */
  accounts: { id: string; platform_code: string; name: string; automation_status?: string }[];
}

export interface SendTask {
  id: string;
  task_type: string;
  platform_account_id: string;
  message_id: string | null;
  may_send: boolean;
  payload: { text?: string; nickname?: string; platform_code?: string };
}

interface HeartbeatResponse {
  leases?: { account_id: string; outcome: string }[];
  accounts?: { id: string; platform_code: string; name?: string; automation_status?: string }[];
  reply_audience?: AiReplyAudience;
  reply_names?: string[];
  auto_send?: boolean;
  recording?: RecordingDirective | null;
  probe?: ProbeDirective | null;
  recorded_packs?: {
    pack_id: string;
    platform_code: string;
    platform_name?: string;
    version_no: number;
    url_patterns?: string[];
    document?: import("@aic/contracts").SelectorPackDocument;
  }[];
}

/**
 * 边端是否应打开标签并巡检该平台。
 * 仅当本品牌存在 automation_status=active 的账号时为真；暂停/风控/未登记都不启动。
 */
export function platformEdgeEnabled(
  accounts: { platform_code: string; automation_status?: string }[],
  platformCode: string,
): boolean {
  return accounts.some(
    (account) => account.platform_code === platformCode && account.automation_status === "active",
  );
}

/** 云端拒绝边端令牌（401/403）。安装包 start.cmd 收到后会进入重新配置。 */
export class CloudAuthError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`cloud_auth_rejected_${status}`);
    this.name = "CloudAuthError";
    this.status = status;
  }
}

/** 心跳带回本品牌的平台账号和自动回复范围，边端不用自己猜该入库到哪。 */
export async function pullCloud(input: {
  apiBase: string;
  token: string;
  accountIds: string[];
  meituan: string;
  douyin: string;
  focus: string;
  reason: string;
  chromeConnected: boolean;
  detectedPlatforms?: string[];
  unknownTabHosts?: string[];
}): Promise<CloudView | null> {
  const response = await fetch(`${input.apiBase}/api/v1/rpa/workers/heartbeat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.token}` },
    body: JSON.stringify({
      contract_version: EDGE_CONTRACT_VERSION,
      edge_version: "0.0.1",
      hostname: hostname(),
      chrome_connected: input.chromeConnected,
      playwright_attached: input.chromeConnected,
      selector_pack_version: SELECTOR_PACK_VERSION,
      platforms: { meituan: input.meituan, douyin: input.douyin },
      detected_platforms: input.detectedPlatforms ?? [],
      unknown_tab_hosts: input.unknownTabHosts ?? [],
      patrol_focus: input.focus,
      patrol_reason: input.reason,
      account_ids: input.accountIds.slice(0, 2),
    }),
  });
  if (response.status === 401 || response.status === 403) {
    throw new CloudAuthError(response.status);
  }
  if (!response.ok) return null;
  const body = await response.json() as { data?: HeartbeatResponse };
  const data = body.data ?? {};
  const accounts = (data.accounts ?? []).map((account) => ({
    id: account.id,
    platform_code: account.platform_code,
    name: account.name ?? account.platform_code,
    automation_status: account.automation_status,
  }));
  /** 只认 active。暂停/风控号不占租约、不入库、不拉发送，避免闸门误显示 lease_ok。 */
  const pickAccountId = (platformCode: string): string => {
    const matched = accounts.filter((account) => account.platform_code === platformCode);
    return matched.find((account) => account.automation_status === "active")?.id ?? "";
  };
  const meituanAccountId = pickAccountId("meituan");
  const douyinAccountId = pickAccountId("douyin");
  const held = (accountId: string) =>
    (data.leases ?? []).some((lease) => lease.account_id === accountId && lease.outcome === "held");
  const recordedPacks: RecordedPackView[] = (data.recorded_packs ?? [])
    .filter((pack) => pack.document?.slots && pack.platform_code)
    .map((pack) => {
      const accountId = pickAccountId(pack.platform_code);
      const account = accounts.find((item) => item.id === accountId);
      return {
        pack_id: pack.pack_id,
        platform_code: pack.platform_code,
        platform_name: pack.platform_name ?? pack.platform_code,
        version_no: pack.version_no,
        url_patterns: pack.url_patterns ?? pack.document?.url_patterns ?? [],
        document: pack.document!,
        account_id: accountId,
        lease_held: account ? held(account.id) : false,
      };
    });
  return {
    meituanAccountId,
    douyinAccountId,
    audience: data.reply_audience === "all" ? "all" : "whitelist",
    names: data.reply_names ?? [],
    meituanLeaseHeld: held(meituanAccountId),
    douyinLeaseHeld: held(douyinAccountId),
    autoSend: data.auto_send === true,
    recording: data.recording ?? null,
    probe: data.probe ?? null,
    recordedPacks,
    accounts,
  };
}

export async function postRecordingCapture(input: {
  apiBase: string;
  token: string;
  sessionId: string;
  slotKey: string;
  css: string;
  tag?: string;
  textSample?: string;
  pageUrl?: string;
}): Promise<boolean> {
  const response = await fetch(`${input.apiBase}/api/v1/rpa/recording/capture`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.token}` },
    body: JSON.stringify({
      session_id: input.sessionId,
      slot_key: input.slotKey,
      css: input.css,
      tag: input.tag,
      text_sample: input.textSample,
      page_url: input.pageUrl,
    }),
  });
  return response.ok;
}

export async function postProbeReport(input: {
  apiBase: string;
  token: string;
  packId: string;
  ok: boolean;
  pageUrl?: string;
  results: { key: string; css: string; found: boolean; count?: number; error?: string }[];
}): Promise<boolean> {
  const response = await fetch(`${input.apiBase}/api/v1/rpa/recording/probe-report`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.token}` },
    body: JSON.stringify({
      pack_id: input.packId,
      ok: input.ok,
      page_url: input.pageUrl,
      results: input.results,
    }),
  });
  return response.ok;
}

/** 拉取本机租约下的发送任务。人工任务始终可能返回；AI 任务受云端 auto_send 约束。 */
export async function pullSendTasks(input: {
  apiBase: string;
  token: string;
}): Promise<{ autoSend: boolean; tasks: SendTask[] }> {
  const response = await fetch(`${input.apiBase}/api/v1/rpa/tasks/pull`, {
    method: "GET",
    headers: { authorization: `Bearer ${input.token}` },
  });
  if (!response.ok) return { autoSend: false, tasks: [] };
  const body = (await response.json()) as {
    data?: { auto_send?: boolean; tasks?: SendTask[] };
  };
  return {
    autoSend: body.data?.auto_send === true,
    tasks: Array.isArray(body.data?.tasks) ? body.data!.tasks! : [],
  };
}

export async function ackSendTask(input: {
  apiBase: string;
  token: string;
  taskId: string;
  result: "sent" | "not_sent" | "uncertain";
  bubbleSeen: boolean;
  errorCode?: string;
}): Promise<boolean> {
  const response = await fetch(`${input.apiBase}/api/v1/rpa/tasks/${input.taskId}/ack`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.token}` },
    body: JSON.stringify({
      result: input.result,
      bubble_seen: input.bubbleSeen,
      error_code: input.errorCode ?? null,
    }),
  });
  return response.ok;
}

/** 一批最多 20 条，和入站接口的上限一致。已有平台消息号的重复条由云端记成 duplicate。 */
export async function postMeituanMessages(input: {
  apiBase: string;
  token: string;
  accountId: string;
  items: IngressDraft[];
}): Promise<{ accepted: number; duplicate: number; skipped: number; error?: string } | null> {
  const counts = { accepted: 0, duplicate: 0, skipped: 0 };
  for (let index = 0; index < input.items.length; index += 20) {
    const batch = input.items.slice(index, index + 20);
    const payload = {
      platform_account_id: input.accountId,
      items: batch.map((item) => {
        const media = (item.mediaUrl || "").trim();
        const row: Record<string, unknown> = {
          client_item_id: item.clientItemId,
          platform_message_id: item.platformMessageId,
          platform_conversation_key: item.platformConversationKey,
          platform_customer_key: item.platformCustomerKey,
          identity_level: item.identityLevel,
          nickname: item.nickname || null,
          direction: item.direction,
          sender_type: item.senderType,
          message_type: item.messageType,
          content_text: item.contentText || null,
          received_at: item.receivedAt,
        };
        if (/^https?:\/\//i.test(media)) row.media_url = media;
        return row;
      }),
    };
    const response = await fetch(`${input.apiBase}/api/v1/rpa/ingress/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${input.token}` },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const sample = payload.items[0] ?? {};
      return {
        accepted: counts.accepted,
        duplicate: counts.duplicate,
        skipped: counts.skipped,
        error: `HTTP ${response.status} keys=${Object.keys(sample).join(",")} n=${payload.items.length} ${detail.slice(0, 240)}`,
      };
    }
    const body = await response.json() as { data?: { items?: { outcome?: string }[] } };
    for (const item of body.data?.items ?? []) {
      if (item.outcome === "accepted") counts.accepted += 1;
      else if (item.outcome === "duplicate" || item.outcome === "echo") counts.duplicate += 1;
      else if (item.outcome === "skipped") counts.skipped += 1;
    }
  }
  return counts;
}
