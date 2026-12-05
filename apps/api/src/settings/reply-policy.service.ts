import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { normalizeReplyName, type AiReplyAudience } from "@aic/contracts";
import { ApiException } from "../common/api-exception";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/request-context";

/** 自动回复范围与平台自动发送闸门。名单外不建会话；自动发送仅白名单受众可开。 */
@Injectable()
export class ReplyPolicyService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** 当前范围。还没保存过时按白名单、自动发送关、名单为空。 */
  async get(actor: AuthUser) {
    const policy = await this.prisma.aiReplyPolicy.findUnique({
      where: { brandId: actor.brandId },
      include: { entries: { orderBy: { createdAt: "asc" } } },
    });
    return {
      audience: policy?.audience === "all" ? "all" : "whitelist",
      names: policy?.entries.map((entry) => entry.name) ?? [],
      auto_send_enabled: policy?.autoSendEnabled === true,
    };
  }

  /**
   * 品牌是否允许 AI 自动在平台点发送。
   * 必须：库内开关开 + 受众为 whitelist。「全部客户」即使误开开关也不发。
   */
  async isAutoSendEnabled(brandId: string): Promise<boolean> {
    const policy = await this.prisma.aiReplyPolicy.findUnique({
      where: { brandId },
      select: { audience: true, autoSendEnabled: true },
    });
    return policy?.autoSendEnabled === true && policy.audience === "whitelist";
  }

  /** 整份替换名单与闸门。审计只记范围、人数和开关，不把昵称再抄进日志。 */
  async save(
    actor: AuthUser,
    input: { audience: AiReplyAudience; names: string[]; auto_send_enabled: boolean },
    ip?: string,
  ) {
    const names = uniqueNames(input.names);
    const autoSendEnabled = input.audience === "whitelist" && input.auto_send_enabled;
    await this.prisma.$transaction(async (tx) => {
      await tx.aiReplyPolicy.upsert({
        where: { brandId: actor.brandId },
        create: {
          brandId: actor.brandId,
          audience: input.audience,
          autoSendEnabled,
        },
        update: {
          audience: input.audience,
          autoSendEnabled,
        },
      });
      await tx.aiReplyWhitelistEntry.deleteMany({ where: { brandId: actor.brandId } });
      if (names.length > 0) {
        await tx.aiReplyWhitelistEntry.createMany({
          data: names.map((name) => ({ brandId: actor.brandId, name })),
        });
      }
    });
    await this.prisma.auditLog.create({
      data: {
        brandId: actor.brandId,
        actorUserId: actor.id,
        action: "ai_reply_policy.update",
        objectType: "ai_reply_policy",
        objectId: actor.brandId,
        summary: {
          audience: input.audience,
          name_count: names.length,
          auto_send_enabled: autoSendEnabled,
        },
        ip: ip ?? null,
      },
    });
    return this.get(actor);
  }
}

/** 去掉空白和重复昵称。过长的不收，避免把整段会话预览存成名单。 */
function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const name = normalizeReplyName(raw);
    if (!name || name.length > 40 || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  if (result.length > 200) {
    throw new ApiException(HttpStatus.BAD_REQUEST, "validation_failed", "白名单最多 200 个昵称");
  }
  return result;
}
