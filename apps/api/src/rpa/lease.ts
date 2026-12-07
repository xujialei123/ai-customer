import { PrismaClient } from "@prisma/client";
import { ACCOUNT_LEASE_MS } from "@aic/contracts";

export type LeaseOutcome = "held" | "blocked" | "paused";

/**
 * 续约成功才允许这台边端扫描和发送。
 * 另一台还持有未过期租约时，不把租约转走，并把账号停在风控。两边都停发。
 * 暂停/风控账号不发租约，避免边端占着停用号却拉不到发送任务。
 */
export async function renewAccountLease(
  db: PrismaClient,
  input: { platformAccountId: string; workerId: string; now: Date },
): Promise<LeaseOutcome> {
  return db.$transaction(async (tx) => {
    const account = await tx.platformAccount.findUnique({
      where: { id: input.platformAccountId },
      select: { automationStatus: true },
    });
    if (!account || account.automationStatus !== "active") {
      return "paused";
    }
    const existing = await tx.accountSessionLease.findUnique({ where: { platformAccountId: input.platformAccountId } });
    const expiredOrSame = !existing || existing.leaseExpiresAt.getTime() <= input.now.getTime() || existing.workerId === input.workerId;
    if (expiredOrSame) {
      const expires = new Date(input.now.getTime() + ACCOUNT_LEASE_MS);
      if (!existing) {
        await tx.accountSessionLease.create({
          data: {
            platformAccountId: input.platformAccountId,
            workerId: input.workerId,
            acquiredAt: input.now,
            leaseExpiresAt: expires,
          },
        });
      } else {
        await tx.accountSessionLease.update({
          where: { platformAccountId: input.platformAccountId },
          data: {
            workerId: input.workerId,
            leaseExpiresAt: expires,
            acquiredAt: existing.workerId === input.workerId ? existing.acquiredAt : input.now,
          },
        });
      }
      return "held";
    }
    await tx.platformAccount.update({
      where: { id: input.platformAccountId },
      data: { automationStatus: "risk_hold", statusReason: "两个边端同时上报这个账号，两边都停止发送" },
    });
    return "blocked";
  });
}
