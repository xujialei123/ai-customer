import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { EnvelopeInterceptor } from "./common/envelope.interceptor";
import { PrismaService } from "./common/prisma.service";
import { RedisService } from "./common/redis.service";
import { TraceMiddleware } from "./common/trace.middleware";
import { AppEnv, assertProductionEnv, loadEnv } from "./config/env";
import { HealthController, HealthService } from "./health/health.controller";
import { AuthService } from "./identity/auth.service";
import { AuthGuard, PermissionGuard } from "./identity/guards";
import { IdentityController } from "./identity/identity.controller";
import { UserService } from "./identity/user.service";
import { OrgController } from "./org/org.controller";
import { OrgService } from "./org/org.service";
import { ChannelController } from "./channel/channel.controller";
import { ChannelService } from "./channel/channel.service";
import { OrderController } from "./order/order.controller";
import { OrderClient, OrderService } from "./order/order.service";
import { MessageController } from "./message/message.controller";
import { MessageService } from "./message/message.service";
import { ContextSummaryService } from "./message/context-summary.service";
import { RpaController } from "./rpa/rpa.controller";
import { RpaService } from "./rpa/rpa.service";
import { ReplyPolicyController } from "./settings/reply-policy.controller";
import { ReplyPolicyService } from "./settings/reply-policy.service";
import { WecomSettingsService } from "./settings/wecom-settings.service";
import { HandoverWordController } from "./settings/handover-word.controller";
import { HandoverWordService } from "./settings/handover-word.service";
import { KnowledgeController } from "./knowledge/knowledge.controller";
import { KnowledgeService } from "./knowledge/knowledge.service";
import { ReportController } from "./report/report.controller";
import { ReportService } from "./report/report.service";
import { NotifyController } from "./notify/notify.controller";
import { NotifyService } from "./notify/notify.service";
import { IncidentController } from "./incident/incident.controller";
import { IncidentService } from "./incident/incident.service";
import { RuleController } from "./rules/rule.controller";
import { RuleService } from "./rules/rule.service";
import { WorkspaceGateway } from "./realtime/workspace.gateway";
import { PresenceController } from "./agent/presence.controller";
import { PresenceService } from "./agent/presence.service";
import { AgentController } from "./agent/agent.controller";
import { AgentService } from "./agent/agent.service";
import { LlmStatusController } from "./ai/llm-status.controller";
import { LlmConfigController } from "./ai/llm-config.controller";
import { LlmConfigService } from "./ai/llm-config.service";
import { PromptController } from "./ai/prompt.controller";
import { PromptService } from "./ai/prompt.service";
import { AiRunController } from "./ai/ai-run.controller";
import { AiRunService } from "./ai/ai-run.service";
import { AuditController } from "./ops/audit.controller";
import { AuditService } from "./ops/audit.service";
import { ConfigController } from "./ops/config.controller";
import { ConfigService } from "./ops/config.service";
import { MonitorController } from "./ops/monitor.controller";
import { MonitorService } from "./ops/monitor.service";
import { TakeoverController } from "./message/takeover.controller";
import { WsTicketService } from "./identity/ws-ticket.service";
import { RecordingController } from "./platform-recording/recording.controller";
import { RecordingService } from "./platform-recording/recording.service";

@Module({
  controllers: [HealthController, IdentityController, OrgController, ChannelController, OrderController, MessageController, TakeoverController, RpaController, ReplyPolicyController, HandoverWordController, KnowledgeController, ReportController, NotifyController, IncidentController, RuleController, PresenceController, AgentController, LlmStatusController, LlmConfigController, PromptController, AiRunController, AuditController, ConfigController, MonitorController, RecordingController],
  providers: [
    {
      provide: AppEnv,
      useFactory: () => {
        const env = loadEnv();
        assertProductionEnv(env);
        return env;
      },
    },
    PrismaService,
    RedisService,
    HealthService,
    AuthService,
    UserService,
    OrgService,
    ChannelService,
    OrderClient,
    OrderService,
    MessageService,
    ContextSummaryService,
    RpaService,
    ReplyPolicyService,
    WecomSettingsService,
    HandoverWordService,
    KnowledgeService,
    ReportService,
    NotifyService,
    IncidentService,
    RuleService,
    PresenceService,
    AgentService,
    LlmConfigService,
    RecordingService,
    PromptService,
    AiRunService,
    AuditService,
    ConfigService,
    MonitorService,
    WsTicketService,
    WorkspaceGateway,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceMiddleware).forRoutes("*");
  }
}
