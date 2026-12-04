/** 日报直接重放当天的业务事件。不读一张另存的数字，避免和事件对不上。 */
import { Inject, Injectable } from "@nestjs/common";
import { shadowAccuracy } from "@aic/contracts";
import { METRIC_SCHEMA_VERSION, rollupByAgent, rollupByPlatform, rollupByStore, rollupDaily, withWorkSeconds, type DailyEvent } from "@aic/metrics";
import { PresenceService } from "../agent/presence.service";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

@Injectable()
export class ReportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  async daily(actor: AuthUser, date: string) {
    const statDate = new Date(`${date}T00:00:00.000Z`);
    const rows = await this.prisma.businessEvent.findMany({
      where: { brandId: actor.brandId, statDate },
      select: {
        eventName: true,
        platformCode: true,
        platformAccountId: true,
        platformCustomerKey: true,
        identityStatus: true,
        conversationId: true,
        occurredAt: true,
        storeId: true,
        storeBindSource: true,
        agentUserId: true,
        payload: true,
      },
    });
    const events: DailyEvent[] = rows;
    const stores = rollupByStore(events);
    const agents = rollupByAgent(events);
    const dayStart = statDate;
    const dayEnd = new Date(statDate.getTime() + 24 * 60 * 60 * 1000);
    const work = new Map<string, number>();
    for (const agent of agents) {
      work.set(agent.agent_user_id, await this.presence.workSecondsForDay(agent.agent_user_id, dayStart, dayEnd));
    }
    const agentsWithWork = withWorkSeconds(agents, work);
    const storeNames = await this.storeNames(stores.attributed.map((item) => item.store_id).filter(Boolean) as string[]);
    const agentNames = await this.agentNames(agentsWithWork.map((item) => item.agent_user_id));
    const total = rollupDaily(events);
    const comment = await this.prisma.dailyReportComment.findUnique({
      where: { brandId_statDate: { brandId: actor.brandId, statDate } },
      select: { body: true, modelName: true },
    });
    return {
      date,
      metric_schema_version: METRIC_SCHEMA_VERSION,
      total,
      platforms: rollupByPlatform(events),
      stores: {
        coverage: stores.coverage,
        unattributed: stores.unattributed,
        items: stores.attributed.map((item) => ({
          store_id: item.store_id,
          store_name: storeNames.get(item.store_id!) ?? "未知门店",
          counts: item.counts,
        })),
      },
      agents: {
        items: agentsWithWork.map((item) => ({
          agent_user_id: item.agent_user_id,
          agent_name: agentNames.get(item.agent_user_id) ?? "未知客服",
          counts: item.counts,
        })),
      },
      comment: comment
        ? { body: comment.body, model_name: comment.modelName, participates_in_metrics: false }
        : null,
    };
  }

  /** 今日看板。数字仍来自当天事件重放，标明 live_reconciled。 */
  async todayLive(actor: AuthUser) {
    const date = shanghaiToday();
    const daily = await this.daily(actor, date);
    const waiting = await this.prisma.takeoverTask.count({
      where: { status: "waiting", conversation: { brandId: actor.brandId } },
    });
    const accountIssues = await this.prisma.incident.count({
      where: {
        brandId: actor.brandId,
        status: { in: ["open", "acknowledged"] },
        incidentType: { in: ["worker_offline", "account_risk", "session_expired"] },
      },
    });
    return {
      date,
      source: "live_reconciled",
      reconciled_at: new Date().toISOString(),
      metric_schema_version: daily.metric_schema_version,
      total: daily.total,
      waiting_takeovers: waiting,
      account_incidents: accountIssues,
      platforms: daily.platforms,
    };
  }

  async agentsReport(actor: AuthUser, date: string) {
    const daily = await this.daily(actor, date);
    return { date, metric_schema_version: daily.metric_schema_version, items: daily.agents.items };
  }

  /** 同步生成 CSV 并落库。没有对象存储时 content 直接可下载。 */
  async createExport(actor: AuthUser, date: string, format: "csv") {
    void format;
    const daily = await this.daily(actor, date);
    const lines = [
      "section,name,consult_customers,inbound_messages,takeover_customers,ai_replies,human_replies",
      csvRow("total", "all", daily.total),
      ...daily.platforms.map((item) => csvRow("platform", item.platform_code, item.counts)),
      ...daily.stores.items.map((item) =>
        csvRow("store", item.store_name, {
          consult_customers: item.counts.consult_customers,
          inbound_messages: item.counts.inbound_messages,
          takeover_customers: 0,
          ai_replies: 0,
          human_replies: 0,
        }),
      ),
      ...daily.agents.items.map((item) =>
        csvRow("agent", item.agent_name, {
          consult_customers: item.counts.served_customers,
          inbound_messages: item.counts.reply_messages,
          takeover_customers: item.counts.takeover_claims,
          ai_replies: 0,
          human_replies: item.counts.reply_messages,
        }),
      ),
    ];
    const content = lines.join("\n");
    const row = await this.prisma.reportExport.create({
      data: {
        brandId: actor.brandId,
        statDate: new Date(`${date}T00:00:00.000Z`),
        format,
        status: "completed",
        requestedBy: actor.id,
        fileName: `daily-${date}.csv`,
        content,
        completedAt: new Date(),
      },
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "report.export",
        objectType: "report_export",
        objectId: row.id,
        summary: { date, format },
        ip: null,
      },
    });
    return { id: row.id, status: row.status, format: row.format, file_name: row.fileName, completed_at: row.completedAt };
  }

  async getExport(actor: AuthUser, id: string) {
    const row = await this.prisma.reportExport.findFirst({ where: { id, brandId: actor.brandId } });
    if (!row) return null;
    return {
      id: row.id,
      status: row.status,
      format: row.format,
      file_name: row.fileName,
      completed_at: row.completedAt,
      download_path: row.status === "completed" ? `/api/v1/reports/exports/${row.id}/content` : null,
      content: row.content,
    };
  }

  /** 重算只是再跑一遍事件汇总，不另写数字表。 */
  async rebuild(actor: AuthUser, date: string) {
    const daily = await this.daily(actor, date);
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "report.rebuild",
        objectType: "daily_report",
        objectId: date,
        summary: { date, event_count_hint: "replayed" },
        ip: null,
      },
    });
    return { date, status: "rebuilt", metric_schema_version: daily.metric_schema_version, total: daily.total };
  }

  /**
   * 影子对照汇总。只统计会不会采用，不会因此打开自动发送。
   * 没有对照记录时采用率是空。
   */
  async shadow(actor: AuthUser) {
    const rows = await this.prisma.aiRun.groupBy({
      by: ["adopted"],
      where: { conversation: { brandId: actor.brandId } },
      _count: { _all: true },
    });
    let adoptedTrue = 0;
    let adoptedFalse = 0;
    let pending = 0;
    for (const row of rows) {
      if (row.adopted === true) adoptedTrue = row._count._all;
      else if (row.adopted === false) adoptedFalse = row._count._all;
      else pending += row._count._all;
    }
    const would = await this.prisma.aiRun.count({
      where: { conversation: { brandId: actor.brandId }, wouldAutoSend: true },
    });
    return {
      ...shadowAccuracy({ adoptedTrue, adoptedFalse, pending }),
      would_auto_send_marked: would,
      auto_send_enabled: false,
    };
  }

  private async storeNames(ids: string[]) {
    if (ids.length === 0) return new Map<string, string>();
    const rows = await this.prisma.store.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  private async agentNames(ids: string[]) {
    if (ids.length === 0) return new Map<string, string>();
    const rows = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    return new Map(rows.map((row) => [row.id, row.name]));
  }
}

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function csvRow(
  section: string,
  name: string,
  counts: {
    consult_customers: number;
    inbound_messages: number;
    takeover_customers: number;
    ai_replies: number;
    human_replies: number;
  },
) {
  const safe = String(name).replaceAll(",", " ");
  return [
    section,
    safe,
    counts.consult_customers,
    counts.inbound_messages,
    counts.takeover_customers,
    counts.ai_replies,
    counts.human_replies,
  ].join(",");
}
