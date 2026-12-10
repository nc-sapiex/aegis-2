import { prismaSystem } from "@/lib/prisma";
import { prismaForTenant } from "@/data-access/prisma";
import { logger } from "@/lib/logger";

/**
 * Weekly retention for the notification bell (spec 2026-12-09 §3): delete
 * in-app notifications that have been read and were created more than 90
 * days ago. Unread rows are never purged, however old.
 *
 * InAppNotification is not an audited table, so no withAuditedMutation.
 * Tenants come from prismaSystem; each delete runs through prismaForTenant
 * so RLS still scopes it, and carries an explicit tenantId.
 */
export const READ_NOTIFICATION_RETENTION_DAYS = 90;

export function purgeCutoff(now: Date): Date {
  return new Date(
    now.getTime() - READ_NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );
}

export async function purgeReadNotifications(
  now: Date = new Date(),
): Promise<number> {
  const cutoff = purgeCutoff(now);
  const tenants = await prismaSystem.tenant.findMany({ select: { id: true } });

  let purged = 0;
  for (const tenant of tenants) {
    try {
      const { count } = await prismaForTenant(
        tenant.id,
      ).inAppNotification.deleteMany({
        where: {
          tenantId: tenant.id,
          readAt: { not: null },
          createdAt: { lt: cutoff },
        },
      });
      purged += count;
    } catch (error) {
      logger.error(
        {
          action: "purge_read_notifications_error",
          tenantId: tenant.id,
          error,
        },
        "Could not purge read notifications for tenant",
      );
    }
  }

  logger.info(
    { action: "purge_read_notifications", purged, tenants: tenants.length },
    "Purged read in-app notifications",
  );
  return purged;
}
