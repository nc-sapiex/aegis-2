import { prismaSystem } from "@/lib/prisma";
import { prismaForTenant } from "@/data-access/prisma";
import {
  withAuditedMutation,
  systemActor,
} from "@/data-access/audited-mutation";
import {
  createInAppNotifications,
  type InAppNotificationInput,
} from "@/data-access/in-app-notifications";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission, type Permission } from "@/lib/permissions";
import { formatDay } from "@/lib/governance-agenda";
import {
  addDays,
  buildReviewCalendar,
  policyReminderStage,
  type PolicyReminderStage,
  type ReviewFrequency,
} from "@/lib/governance-calendar-engine";
import type { Role } from "@/generated/prisma/enums";

/**
 * M20 governance reminders (daily, 06:15 IST): in-app notifications for
 *
 * - policies 30 days, 7 days before and after their next review date — to
 *   the policy owner, or every policy:manage holder when there is none;
 * - mandated Board / ACB reviews due within 14 days or overdue — to
 *   board:reporting holders;
 * - committee action items past due — to the item owner.
 *
 * Only tenants with the governance flag on are visited. Each reminder is
 * sent once: a policy stage once per review cycle, a review occurrence or
 * an action item once per stage, de-duplicated against existing
 * InAppNotification rows (type + href + recipient).
 */

const STAGE_TEXT: Record<PolicyReminderStage, string> = {
  DUE_30: "due for review within 30 days",
  DUE_7: "due for review within 7 days",
  OVERDUE: "overdue for review",
};

export async function processGovernanceReminders(
  today: Date = new Date(),
): Promise<void> {
  const tenants = await prismaSystem.tenant.findMany({
    select: { id: true, name: true },
  });
  let sent = 0;
  for (const tenant of tenants) {
    try {
      if (!(await isFeatureEnabled(tenant.id, MODULE_FLAGS.governance))) {
        continue;
      }
      sent += await remindTenant(tenant.id, today);
    } catch (error) {
      console.error(
        `[governance-reminders] tenant ${tenant.name} failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  console.log(
    `[governance-reminders] ${sent} reminders across ${tenants.length} tenants`,
  );
}

export async function remindTenant(
  tenantId: string,
  today: Date,
): Promise<number> {
  const db = prismaForTenant(tenantId);
  const [users, policies, reviewItems, completions, actions] =
    await Promise.all([
      db.user.findMany({
        where: { tenantId, status: "ACTIVE" },
        select: { id: true, roles: true },
      }),
      db.policyDocument.findMany({
        where: {
          tenantId,
          status: { not: "SUPERSEDED" },
          reviewDueDate: { not: null },
        },
        select: { id: true, name: true, ownerId: true, reviewDueDate: true },
      }),
      db.boardReviewItem.findMany({
        where: { tenantId, isActive: true },
        select: {
          id: true,
          title: true,
          frequency: true,
          dueDayOffset: true,
          createdAt: true,
        },
      }),
      db.boardReviewCompletion.findMany({
        where: { tenantId },
        select: { reviewItemId: true, periodKey: true, completedAt: true },
      }),
      db.committeeActionItem.findMany({
        where: { tenantId, status: "OPEN", dueDate: { lt: today } },
        select: {
          id: true,
          meetingId: true,
          description: true,
          dueDate: true,
          ownerId: true,
        },
      }),
    ]);

  const holders = (permission: Permission) =>
    users
      .filter((u) => hasPermission(u.roles as Role[], permission))
      .map((u) => u.id);
  const activeIds = new Set(users.map((u) => u.id));

  const candidates: (InAppNotificationInput & { since?: Date })[] = [];

  for (const p of policies) {
    const stage = policyReminderStage(p.reviewDueDate, today);
    if (!stage || !p.reviewDueDate) continue;
    const recipients =
      p.ownerId && activeIds.has(p.ownerId)
        ? [p.ownerId]
        : holders("policy:manage");
    for (const recipientId of recipients) {
      candidates.push({
        tenantId,
        recipientId,
        type: `policy.review_${stage.toLowerCase()}`,
        title: `${p.name} is ${STAGE_TEXT[stage]}`,
        body: `Next review date ${formatDay(p.reviewDueDate)}.`,
        href: `/governance/policies/${p.id}`,
        // One reminder per stage per review cycle.
        since: addDays(p.reviewDueDate, -31),
      });
    }
  }

  const due = buildReviewCalendar(
    reviewItems.map((i) => ({
      id: i.id,
      title: i.title,
      frequency: i.frequency as ReviewFrequency,
      dueDayOffset: i.dueDayOffset,
      activeFrom: i.createdAt,
    })),
    completions,
    { from: addDays(today, -365), to: addDays(today, 14), today },
  ).filter((o) => o.status === "OVERDUE" || o.status === "DUE_SOON");
  const reporters = holders("board:reporting");
  for (const o of due) {
    const overdue = o.status === "OVERDUE";
    for (const recipientId of reporters) {
      candidates.push({
        tenantId,
        recipientId,
        type: overdue ? "board_review.overdue" : "board_review.due_soon",
        title: `${o.title} (${o.periodLabel}) ${overdue ? "is overdue" : "falls due soon"}`,
        body: `Due ${formatDay(o.dueDate)}.`,
        href: `/governance/calendar#${o.reviewItemId}-${o.periodKey}`,
      });
    }
  }

  for (const a of actions) {
    if (!a.ownerId || !activeIds.has(a.ownerId)) continue;
    candidates.push({
      tenantId,
      recipientId: a.ownerId,
      type: "governance.action_overdue",
      title: "Committee action past its due date",
      body: `${a.description}${a.dueDate ? ` — due ${formatDay(a.dueDate)}` : ""}`,
      href: `/governance/meetings/${a.meetingId}#action-${a.id}`,
    });
  }

  if (candidates.length === 0) return 0;

  // De-duplicate against reminders already sent.
  const existing = await db.inAppNotification.findMany({
    where: {
      tenantId,
      type: { in: [...new Set(candidates.map((c) => c.type))] },
      href: { in: [...new Set(candidates.map((c) => c.href ?? ""))] },
    },
    select: { recipientId: true, type: true, href: true, createdAt: true },
  });
  const fresh = candidates.filter(
    (c) =>
      !existing.some(
        (e) =>
          e.recipientId === c.recipientId &&
          e.type === c.type &&
          e.href === c.href &&
          (!c.since || e.createdAt >= c.since),
      ),
  );
  if (fresh.length === 0) return 0;

  await withAuditedMutation(
    systemActor(tenantId),
    "governance.reminders_sent",
    (tx) =>
      createInAppNotifications(
        tx,
        fresh.map(({ since: _since, ...n }) => n),
      ),
  );
  return fresh.length;
}
