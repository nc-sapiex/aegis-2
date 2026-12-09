import { prismaSystem } from "@/lib/prisma";
import { prismaForTenant } from "@/data-access/prisma";
import {
  withAuditedMutation,
  systemActor,
} from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  daysOverdue,
  isMilestoneOverdue,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";

/**
 * Daily (inside deadline-check): notify action-plan owners — and the issue
 * owner when different — once per milestone that has passed its target date
 * while still open. `overdueNotifiedAt` makes it once only; the claim and the
 * notification commit together.
 *
 * Tenants without the `issues` module flag are skipped.
 */
export async function processIssueMilestoneOverdue(
  asOf: Date = new Date(),
): Promise<number> {
  const tenants = await prismaSystem.tenant.findMany({ select: { id: true } });
  let total = 0;
  for (const tenant of tenants) {
    try {
      if (!(await isFeatureEnabled(tenant.id, MODULE_FLAGS.issues))) continue;
      total += await notifyOverdueForTenant(tenant.id, asOf);
    } catch (error) {
      console.error(
        `[issue-milestone-overdue] tenant ${tenant.id}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  console.log(`[issue-milestone-overdue] ${total} overdue notifications`);
  return total;
}

async function notifyOverdueForTenant(
  tenantId: string,
  asOf: Date,
): Promise<number> {
  const startOfToday = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()),
  );
  const candidates = await prismaForTenant(
    tenantId,
  ).actionPlanMilestone.findMany({
    where: {
      tenantId,
      status: { in: ["PENDING", "IN_PROGRESS"] },
      targetDate: { lt: startOfToday },
      overdueNotifiedAt: null,
      actionPlan: {
        tenantId,
        status: { not: "CANCELLED" },
        issue: { status: { notIn: ["CLOSED", "ACCEPTED_RISK"] } },
      },
    },
    select: {
      id: true,
      title: true,
      weightPct: true,
      status: true,
      targetDate: true,
      actionPlan: {
        select: {
          title: true,
          issueId: true,
          assignedToId: true,
          issue: { select: { issueCode: true, ownerId: true } },
        },
      },
    },
    take: 500,
  });

  let sent = 0;
  for (const m of candidates) {
    const milestone = {
      weightPct: m.weightPct,
      status: m.status as MilestoneStatus,
      targetDate: m.targetDate,
    };
    if (!isMilestoneOverdue(milestone, asOf)) continue;
    const recipients = [
      ...new Set(
        [m.actionPlan.assignedToId, m.actionPlan.issue.ownerId].filter(
          (id): id is string => !!id,
        ),
      ),
    ];
    const days = daysOverdue(m.targetDate, asOf);
    const claimed = await withAuditedMutation(
      systemActor(tenantId),
      "action_plan.milestone_overdue_notified",
      async (tx) => {
        const { count } = await tx.actionPlanMilestone.updateMany({
          where: { id: m.id, tenantId, overdueNotifiedAt: null },
          data: { overdueNotifiedAt: asOf },
        });
        if (count !== 1) return false;
        for (const recipientId of recipients) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId,
            type: "action_plan.milestone_overdue",
            title: `Milestone overdue by ${days} day${days === 1 ? "" : "s"}`,
            body: `${m.title} — ${m.actionPlan.title}${
              m.actionPlan.issue.issueCode
                ? ` (${m.actionPlan.issue.issueCode})`
                : ""
            }`,
            href: `/issues/${m.actionPlan.issueId}`,
          });
        }
        return true;
      },
    );
    if (claimed) sent += recipients.length;
  }
  return sent;
}
