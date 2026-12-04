/**
 * 已实现的口径。页面上的数字必须能由这些事件重算出来。
 * 没有满意度。未确认身份不进 consult_customers。
 */
export interface MetricDefinition {
  key: string;
  version: number;
  eventNames: string[];
  note: string;
}

export const metricDefinitions: MetricDefinition[] = [
  { key: "consult_customers", version: 1, eventNames: ["message.inbound.accepted"], note: "已确认身份的去重客户。未确认身份另计。" },
  { key: "unconfirmed_consults", version: 1, eventNames: ["message.inbound.accepted"], note: "身份未确认的去重客户，不进正式咨询人数。" },
  { key: "conversations_created", version: 1, eventNames: ["conversation.created"], note: "新建会话次数，重开不算在这里。" },
  { key: "inbound_messages", version: 1, eventNames: ["message.inbound.accepted"], note: "入站条数，同一客户多条会分开计。" },
  { key: "takeover_customers", version: 1, eventNames: ["takeover.created"], note: "当天新建接管的已确认客户。" },
  { key: "handover_rate", version: 1, eventNames: ["takeover.created", "message.inbound.accepted"], note: "接管人数除以正式咨询人数。分母为 0 时为空。" },
];

export type { DailyCounts, DailyEvent } from "./daily";
export { METRIC_SCHEMA_VERSION, averageFirstResponseSeconds, rollupByPlatform, rollupDaily } from "./daily";
export type { StoreCounts, StoreRollup } from "./store";
export { RELIABLE_STORE_BINDS, rollupByStore } from "./store";
export type { AgentCounts, AgentRollup } from "./agent";
export { rollupByAgent, withWorkSeconds } from "./agent";
