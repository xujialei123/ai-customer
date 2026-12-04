/**
 * 平台录制：结构化选择器槽位。
 * 只存 CSS / 文本样例，不存可执行 JavaScript。
 */

export const RECORDING_SLOT_KEYS = [
  "session_list",
  "session_item",
  "message_list",
  "inbound_bubble",
  "outbound_bubble",
  "composer",
  "send_button",
] as const;

export type RecordingSlotKey = (typeof RECORDING_SLOT_KEYS)[number];

export interface RecordingSlotMeta {
  key: RecordingSlotKey;
  label: string;
  instruction: string;
  required: boolean;
}

/** 录制向导按这个顺序请人点选。 */
export const RECORDING_SLOTS: readonly RecordingSlotMeta[] = [
  {
    key: "session_list",
    label: "会话列表区域",
    instruction: "请点击左侧（或会话列表所在）整块列表区域",
    required: true,
  },
  {
    key: "session_item",
    label: "单条会话",
    instruction: "请点击列表里的一条顾客会话（整行/整张卡片）",
    required: true,
  },
  {
    key: "message_list",
    label: "消息气泡区域",
    instruction: "请点击聊天记录所在的消息列表区域",
    required: true,
  },
  {
    key: "inbound_bubble",
    label: "顾客消息气泡",
    instruction: "请点击一条顾客发来的气泡（可选，有助于区分方向）",
    required: false,
  },
  {
    key: "outbound_bubble",
    label: "客服消息气泡",
    instruction: "请点击一条客服/自己发出的气泡（可选）",
    required: false,
  },
  {
    key: "composer",
    label: "输入框",
    instruction: "请点击回复输入框",
    required: true,
  },
  {
    key: "send_button",
    label: "发送按钮",
    instruction: "请点击发送按钮（先不要真的发出敏感内容）",
    required: true,
  },
] as const;

export interface SelectorBinding {
  css: string;
  tag?: string;
  text_sample?: string;
  recorded_url?: string;
  recorded_at: string;
}

export interface SelectorPackDocument {
  schema_version: 1;
  /** 主机或路径子串，用于认页。例如 life.douyin.com */
  url_patterns: string[];
  slots: Partial<Record<RecordingSlotKey, SelectorBinding>>;
}

export function requiredRecordingSlots(): RecordingSlotMeta[] {
  return RECORDING_SLOTS.filter((slot) => slot.required);
}

/** 下一个未采集槽位。skipOptional 为 true 时跳过未填的可选槽。 */
export function nextRecordingSlot(
  captured: Partial<Record<RecordingSlotKey, SelectorBinding>>,
  skipOptional = false,
): RecordingSlotMeta | null {
  for (const slot of RECORDING_SLOTS) {
    if (captured[slot.key]?.css?.trim()) continue;
    if (!slot.required && skipOptional) continue;
    return slot;
  }
  return null;
}

/** 必填槽位是否齐全。可选槽位可空。 */
export function requiredSlotsComplete(slots: Partial<Record<RecordingSlotKey, SelectorBinding>>): boolean {
  return requiredRecordingSlots().every((slot) => Boolean(slots[slot.key]?.css?.trim()));
}

export function emptySelectorPack(urlPatterns: string[] = []): SelectorPackDocument {
  return { schema_version: 1, url_patterns: urlPatterns, slots: {} };
}

export function packProbeChecklist(doc: SelectorPackDocument): { key: RecordingSlotKey; css: string; required: boolean }[] {
  return RECORDING_SLOTS.filter((slot) => doc.slots[slot.key]?.css).map((slot) => ({
    key: slot.key,
    css: doc.slots[slot.key]!.css,
    required: slot.required,
  }));
}
