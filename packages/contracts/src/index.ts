export type { PermissionCode, RoleCode } from "./permissions";
export { PERMISSIONS, ROLE_CODES, ROLE_PRESETS } from "./permissions";
export { digitsOnly, maskPhone } from "./phone";
export type { OrderGrade, OrderLookup, SpokenOrder, YlLaundryOrderRow } from "./order-query";
export {
  applyOrderDetail,
  extractOrderLookup,
  filterLaundryOrders,
  gradeLaundryOrders,
  guardOrderCustomerReply,
  orderFactsForModel,
  orderRewriteSystemPrompt,
  spokenOrderFallbackText,
} from "./order-query";
export type { PlannerOrderSlots, PlannerResult, PlannerRisk } from "./planner";
export {
  defaultPlannerSystemPrompt,
  lookupFromPlannerSlots,
  mergeOrderLookup,
  parsePlannerOutput,
} from "./planner";
export {
  isPageReplay,
  messageFingerprint,
  replyBlockReason,
  normalizeMessageText,
  reopenPolicyForClose,
  serviceModeAfterReopen,
  handoverEscalation,
  shouldReleaseAssignee,
  shouldCloseAiIdle,
  aiIdleResolution,
  unrepliedEscalation,
  AI_IDLE_CLOSE_MS,
  ASSIGNEE_RELEASE_MS,
  SUPERVISOR_WAIT_MS,
  SEVERE_WAIT_MS,
  REPLAY_WINDOW_MS,
} from "./message-dedup";
export type { FingerprintInput, HandoverEscalation } from "./message-dedup";
export type { AiReplyAudience } from "./ai-reply";
export { aiAutoReplyEligible, normalizeReplyName, replyNameListed } from "./ai-reply";
export type { CustomerIntent, TurnPlan, UtteranceKind } from "./suggest-turn";
export {
  AFTERCARE_CARE_REPLY,
  CUSTOMER_CONFIRM,
  IMAGE_CARE_REPLY,
  asksPriceOrFee,
  asksSla,
  classifyCustomerIntent,
  classifyCustomerUtterance,
  guardModelReply,
  handoverCareFallback,
  handoverCareSystemPrompt,
  isAftercareCustomerText,
  isInternalHandoverDraft,
  planCustomerTurn,
  scrubPlatformNames,
} from "./suggest-turn";
export type { ChatContextMessage, RawChatMessage } from "./chat-context";
export {
  CHAT_CONTEXT_MAX_CHARS,
  CHAT_CONTEXT_MAX_MESSAGES,
  CONTEXT_SUMMARY_EVERY_N,
  CONTEXT_SUMMARY_MAX_CHARS,
  buildContextSummaryUserPrompt,
  buildSuggestChatMessages,
  contextSummarySystemPrompt,
  isParrotingRecentHuman,
  shouldRefreshContextSummary,
} from "./chat-context";
export { DEFAULT_HANDOVER_WORDS, handoverPublishErrors, handoverWordsMatch, normalizeHandoverWords } from "./handover-words";
export { WECOM_COOLDOWN_MS, WORKER_OFFLINE_INCIDENT_MS, shouldOpenWorkerIncident, webhookTail, wecomAccepted, wecomIncidentBody, wecomNoticeBody } from "./notify";
export { shadowAccuracy, workSecondsInWindow, WORK_PRESENCES } from "./presence";
export type { PresenceSegment } from "./presence";
export {
  RULES_REFRESH_CHANNEL,
  applyRules,
  defaultRuleDocument,
  rulePublishErrors,
} from "./rules";
export type { RuleAction, RuleCondition, RuleContext, RuleDefinition, RuleHit } from "./rules";
export {
  MODEL_FAIL_REASONS,
  MODEL_MIN_ATTEMPTS,
  MODEL_WINDOW_MS,
  ORDER_FAIL_STREAK,
  QUEUE_BACKLOG_AGE_MS,
  QUEUE_BACKLOG_COUNT,
  countDuplicateAiReplies,
  duplicateReplyRate,
  shouldOpenModelUnavailable,
  shouldOpenOrderApiDown,
  shouldOpenQueueBacklog,
} from "./monitor";
export type { ActivePlatformCode, KnownPlatformCode, ListedSession, PageState, PageTarget, PatrolPlan } from "./rpa";
export {
  ACCOUNT_LEASE_MS,
  ACTIVE_PLATFORM_CODES,
  CLAIM_WINDOW_MS,
  EDGE_CONTRACT_VERSION,
  HEARTBEAT_OFFLINE_MS,
  KNOWN_PLATFORM_CODES,
  SELECTOR_PACK_VERSION,
  ackStatus,
  claimAction,
  classifyTarget,
  contractAcceptsSend,
  hasDuplicateNames,
  isKuaishouFingerprintUrl,
  listDetectedPlatforms,
  listNeedsAttention,
  listNeedsAttentionScoped,
  listUnknownTabHosts,
  matchKnownFingerprint,
  planPatrol,
  summarizePlatform,
  workerLiveness,
} from "./rpa";

export type { RecordingSlotKey, RecordingSlotMeta, SelectorBinding, SelectorPackDocument } from "./platform-recording";
export {
  RECORDING_SLOTS,
  RECORDING_SLOT_KEYS,
  emptySelectorPack,
  nextRecordingSlot,
  packProbeChecklist,
  requiredRecordingSlots,
  requiredSlotsComplete,
} from "./platform-recording";

export interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  trace_id: string;
}
