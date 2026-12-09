import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  derivePlanStatus,
  deriveProgressStatus,
  planCompletion,
  summariseIssueClosure,
  type ActionPlanStatus,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";
import {
  canTransitionIssue,
  isIssueStatus,
  type IssueStatus,
} from "@/lib/issue-state-machine";

/**
 * Shared helpers for the issue server actions. Not an action entry point.
 */

/** A refusal raised inside a transaction; its message is safe to show. */
export class IssueActionError extends Error {}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof IssueActionError ? error.message : fallback;
}

/**
 * Session for an issue write, or the refusal to return. The caller still
 * checks hasPermission itself — this only adds the module flag.
 */
export async function issuesSession() {
  const session = await getRequiredSession();
  const enabled = await isFeatureEnabled(
    session.user.tenantId,
    MODULE_FLAGS.issues,
  );
  return { session, enabled };
}

export const MODULE_OFF = "Issue management is not enabled for this bank.";

/**
 * Recompute every plan's cached status and completion from its milestones,
 * then move the issue to the progress state the plans imply. Runs on the
 * caller's transaction. Terminal issues are left alone. A pending closure
 * request is withdrawn if the plans are no longer all complete.
 *
 * Writes Issue and ActionPlan, which carry audit_trigger: every caller passes
 * the `tx` of its withAuditedMutation callback (src/actions/issues/
 * action-plans.ts), so the trigger has the actor context it needs.
 */
export async function syncIssueProgress(
  tx: Prisma.TransactionClient,
  tenantId: string,
  issueId: string,
  actorId: string,
): Promise<IssueStatus> {
  const issue = await tx.issue.findFirst({
    where: { id: issueId, tenantId },
    select: {
      id: true,
      status: true,
      ownerId: true,
      closureRequestedById: true,
      actionPlans: {
        where: { tenantId },
        select: {
          id: true,
          status: true,
          completionPct: true,
          milestones: {
            where: { tenantId },
            select: { weightPct: true, status: true, targetDate: true },
          },
        },
      },
    },
  });
  if (!issue) throw new IssueActionError("Issue not found.");

  const plans = issue.actionPlans.map((p) => ({
    id: p.id,
    storedStatus: p.status,
    storedPct: p.completionPct,
    status: p.status as ActionPlanStatus,
    milestones: p.milestones.map((m) => ({
      ...m,
      status: m.status as MilestoneStatus,
    })),
  }));

  for (const plan of plans) {
    const status = derivePlanStatus(plan);
    const pct = planCompletion({ ...plan, status });
    if (status !== plan.storedStatus || pct !== plan.storedPct) {
      await tx.actionPlan.updateMany({
        where: { id: plan.id, tenantId },
        data: { status, completionPct: pct },
      });
    }
    plan.status = status;
  }

  const current = (
    isIssueStatus(issue.status) ? issue.status : "OPEN"
  ) as IssueStatus;
  const summary = summariseIssueClosure(plans);
  const target = deriveProgressStatus(current, summary);

  const data: Prisma.IssueUpdateManyMutationInput = {};
  if (target !== current) {
    const check = canTransitionIssue(current, target, {
      actorId,
      canManage: true, // progress follows the plans; the caller was authorised
      canAcceptRisk: false,
      ownerId: issue.ownerId,
      closureRequestedById: issue.closureRequestedById,
      readyForClosure: summary.readyForClosure,
    });
    if (check.allowed) data.status = target;
  }
  if (issue.closureRequestedById && !summary.readyForClosure) {
    data.closureRequestedById = null;
    data.closureRequestedAt = null;
    data.closureRemarks = null;
  }
  if (Object.keys(data).length > 0) {
    await tx.issue.updateMany({ where: { id: issue.id, tenantId }, data });
  }
  return (data.status as IssueStatus | undefined) ?? current;
}
