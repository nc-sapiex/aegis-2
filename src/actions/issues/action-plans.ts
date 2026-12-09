"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission, type Role } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  remainingWeight,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";
import {
  AddMilestoneSchema,
  AssignPlanOwnerSchema,
  CreateActionPlanSchema,
  PlanIdSchema,
  RevisePlanDueDateSchema,
  SetMilestoneStatusSchema,
  type AddMilestoneInput,
  type AssignPlanOwnerInput,
  type CreateActionPlanInput,
  type IssueActionResult,
  type PlanIdInput,
  type RevisePlanDueDateInput,
  type SetMilestoneStatusInput,
} from "./schemas";
import {
  IssueActionError,
  MODULE_OFF,
  errorMessage,
  issuesSession,
  syncIssueProgress,
} from "./progress";

/**
 * Action plan and milestone writes (SDD M12). After every change the plan's
 * cached status/completion and the issue's progress state are recomputed by
 * syncIssueProgress on the same transaction.
 */

const FINISHED_ISSUE = "This issue is finished; its plans cannot change.";

async function assertOwner(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ownerId: string,
) {
  const owner = await tx.user.findFirst({
    where: { id: ownerId, tenantId, status: "ACTIVE" },
    select: { id: true, roles: true },
  });
  if (!owner || !hasPermission(owner.roles as Role[], "issue:read")) {
    throw new IssueActionError(
      "Choose an owner who has access to issue management.",
    );
  }
}

async function notifyPlanOwner(
  tx: Prisma.TransactionClient,
  tenantId: string,
  plan: { title: string; issueId: string },
  ownerId: string,
  actorId: string,
) {
  if (ownerId === actorId) return;
  await createInAppNotification(tx, {
    tenantId,
    recipientId: ownerId,
    type: "action_plan.assigned",
    title: "You own a corrective action",
    body: plan.title,
    href: `/issues/${plan.issueId}`,
  });
}

/** The plan with its issue, refusing plans on a finished issue. */
async function loadPlan(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actionPlanId: string,
) {
  const plan = await tx.actionPlan.findFirst({
    where: { id: actionPlanId, tenantId },
    select: {
      id: true,
      issueId: true,
      title: true,
      status: true,
      dueDate: true,
      revisedDueDate: true,
      dueDateRevisions: true,
      assignedToId: true,
      issue: { select: { status: true, tenantId: true } },
    },
  });
  if (!plan || plan.issue.tenantId !== tenantId) {
    throw new IssueActionError("Action plan not found.");
  }
  if (plan.issue.status === "CLOSED" || plan.issue.status === "ACCEPTED_RISK") {
    throw new IssueActionError(FINISHED_ISSUE);
  }
  return plan;
}

async function guardManage() {
  const { session, enabled } = await issuesSession();
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { error: "You cannot manage issues." as const, session };
  }
  if (!enabled) return { error: MODULE_OFF, session };
  return { error: null, session };
}

// ─── createActionPlan ───────────────────────────────────────────────────────

export async function createActionPlan(
  input: CreateActionPlanInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { error, session } = await guardManage();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;
  const parsed = CreateActionPlanSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const plan = await withAuditedMutation(
      userActor(session),
      "action_plan.created",
      async (tx) => {
        const issue = await tx.issue.findFirst({
          where: { id: v.issueId, tenantId },
          select: { id: true, status: true },
        });
        if (!issue) throw new IssueActionError("Issue not found.");
        if (issue.status === "CLOSED" || issue.status === "ACCEPTED_RISK") {
          throw new IssueActionError(FINISHED_ISSUE);
        }
        await assertOwner(tx, tenantId, v.ownerId);
        const created = await tx.actionPlan.create({
          data: {
            tenantId,
            issueId: v.issueId,
            title: v.title,
            description: v.description,
            priority: v.priority,
            dueDate: v.dueDate,
            assignedToId: v.ownerId,
            status: "NOT_STARTED",
            evidence: [],
            createdById: session.user.id,
          },
          select: { id: true, title: true, issueId: true },
        });
        await notifyPlanOwner(
          tx,
          tenantId,
          created,
          v.ownerId,
          session.user.id,
        );
        await syncIssueProgress(tx, tenantId, v.issueId, session.user.id);
        return created;
      },
    );
    revalidatePath(`/issues/${v.issueId}`);
    return { success: true, data: { id: plan.id } };
  } catch (err) {
    logger.error(
      { error: err, action: "create_action_plan", tenantId },
      "createActionPlan",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not add the action plan."),
    };
  }
}

// ─── assignActionPlanOwner ──────────────────────────────────────────────────

export async function assignActionPlanOwner(
  input: AssignPlanOwnerInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { error, session } = await guardManage();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;
  const parsed = AssignPlanOwnerSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { actionPlanId, ownerId } = parsed.data;

  try {
    const issueId = await withAuditedMutation(
      userActor(session),
      "action_plan.owner_assigned",
      async (tx) => {
        const plan = await loadPlan(tx, tenantId, actionPlanId);
        if (plan.assignedToId === ownerId) return plan.issueId;
        await assertOwner(tx, tenantId, ownerId);
        await tx.actionPlan.updateMany({
          where: { id: actionPlanId, tenantId },
          data: { assignedToId: ownerId },
        });
        await notifyPlanOwner(tx, tenantId, plan, ownerId, session.user.id);
        return plan.issueId;
      },
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: actionPlanId } };
  } catch (err) {
    logger.error(
      { error: err, action: "assign_plan_owner", tenantId },
      "assignActionPlanOwner",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not assign the owner."),
    };
  }
}

// ─── reviseActionPlanDueDate ────────────────────────────────────────────────

export async function reviseActionPlanDueDate(
  input: RevisePlanDueDateInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { error, session } = await guardManage();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;
  const parsed = RevisePlanDueDateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { actionPlanId, revisedDueDate, reason } = parsed.data;

  try {
    const issueId = await withAuditedMutation(
      userActor(session),
      "action_plan.due_date_revised",
      async (tx) => {
        const plan = await loadPlan(tx, tenantId, actionPlanId);
        if (plan.status === "COMPLETED" || plan.status === "CANCELLED") {
          throw new IssueActionError("A finished plan keeps its dates.");
        }
        const history = Array.isArray(plan.dueDateRevisions)
          ? (plan.dueDateRevisions as Prisma.JsonArray)
          : [];
        const from = plan.revisedDueDate ?? plan.dueDate;
        await tx.actionPlan.updateMany({
          where: { id: actionPlanId, tenantId },
          data: {
            revisedDueDate,
            dueDateRevisions: [
              ...history,
              {
                from: from.toISOString().slice(0, 10),
                to: revisedDueDate.toISOString().slice(0, 10),
                reason,
                byId: session.user.id,
                at: new Date().toISOString(),
              },
            ],
          },
        });
        return plan.issueId;
      },
      reason,
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: actionPlanId } };
  } catch (err) {
    logger.error(
      { error: err, action: "revise_plan_due_date", tenantId },
      "reviseActionPlanDueDate",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not revise the date."),
    };
  }
}

// ─── cancel / complete a plan ───────────────────────────────────────────────

export async function cancelActionPlan(
  input: PlanIdInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { error, session } = await guardManage();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;
  const parsed = PlanIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { actionPlanId } = parsed.data;

  try {
    const issueId = await withAuditedMutation(
      userActor(session),
      "action_plan.cancelled",
      async (tx) => {
        const plan = await loadPlan(tx, tenantId, actionPlanId);
        if (plan.status === "CANCELLED") {
          throw new IssueActionError("The plan is already cancelled.");
        }
        await tx.actionPlan.updateMany({
          where: { id: actionPlanId, tenantId },
          data: { status: "CANCELLED", completionPct: 0 },
        });
        await syncIssueProgress(tx, tenantId, plan.issueId, session.user.id);
        return plan.issueId;
      },
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: actionPlanId } };
  } catch (err) {
    logger.error(
      { error: err, action: "cancel_action_plan", tenantId },
      "cancelActionPlan",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not cancel the plan."),
    };
  }
}

/**
 * Mark a plan with no milestones complete (a plan with milestones completes
 * when its last milestone does). Allowed for issue:manage or the plan owner.
 */
export async function completeActionPlan(
  input: PlanIdInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "issue:manage");
  if (!canManage && !hasPermission(session.user.roles, "issue:read")) {
    return { success: false, error: "You cannot update action plans." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = PlanIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { actionPlanId } = parsed.data;

  try {
    const issueId = await withAuditedMutation(
      userActor(session),
      "action_plan.completed",
      async (tx) => {
        const plan = await loadPlan(tx, tenantId, actionPlanId);
        if (!canManage && plan.assignedToId !== session.user.id) {
          throw new IssueActionError(
            "Only the plan owner or an issue manager can do this.",
          );
        }
        const milestones = await tx.actionPlanMilestone.count({
          where: { tenantId, actionPlanId, status: { not: "CANCELLED" } },
        });
        if (milestones > 0) {
          throw new IssueActionError("Complete the plan's milestones instead.");
        }
        if (plan.status === "COMPLETED" || plan.status === "CANCELLED") {
          throw new IssueActionError("The plan is already finished.");
        }
        await tx.actionPlan.updateMany({
          where: { id: actionPlanId, tenantId },
          data: { status: "COMPLETED", completionPct: 100 },
        });
        await syncIssueProgress(tx, tenantId, plan.issueId, session.user.id);
        return plan.issueId;
      },
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: actionPlanId } };
  } catch (err) {
    logger.error(
      { error: err, action: "complete_action_plan", tenantId },
      "completeActionPlan",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not complete the plan."),
    };
  }
}

// ─── Milestones ─────────────────────────────────────────────────────────────

export async function addMilestone(
  input: AddMilestoneInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { error, session } = await guardManage();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;
  const parsed = AddMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "action_plan.milestone_added",
      async (tx) => {
        const plan = await loadPlan(tx, tenantId, v.actionPlanId);
        if (plan.status === "CANCELLED") {
          throw new IssueActionError("A cancelled plan takes no milestones.");
        }
        const existing = await tx.actionPlanMilestone.findMany({
          where: { tenantId, actionPlanId: v.actionPlanId },
          select: { weightPct: true, status: true, sortOrder: true },
        });
        const left = remainingWeight(
          existing.map((m) => ({ ...m, status: m.status as MilestoneStatus })),
        );
        if (v.weightPct > left) {
          throw new IssueActionError(
            `Only ${left}% of the plan's weight is left to allocate.`,
          );
        }
        const created = await tx.actionPlanMilestone.create({
          data: {
            tenantId,
            actionPlanId: v.actionPlanId,
            sortOrder:
              existing.reduce((max, m) => Math.max(max, m.sortOrder), 0) + 1,
            title: v.title,
            targetDate: v.targetDate,
            weightPct: v.weightPct,
            status: "PENDING",
          },
          select: { id: true },
        });
        await syncIssueProgress(tx, tenantId, plan.issueId, session.user.id);
        return { id: created.id, issueId: plan.issueId };
      },
    );
    revalidatePath(`/issues/${result.issueId}`);
    return { success: true, data: { id: result.id } };
  } catch (err) {
    logger.error(
      { error: err, action: "add_milestone", tenantId },
      "addMilestone",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not add the milestone."),
    };
  }
}

/**
 * Move a milestone. Allowed for issue:manage or the plan owner. Completing
 * the last open milestone completes the plan and may make the issue
 * partially closed or ready for closure.
 */
export async function setMilestoneStatus(
  input: SetMilestoneStatusInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "issue:manage");
  if (!canManage && !hasPermission(session.user.roles, "issue:read")) {
    return { success: false, error: "You cannot update milestones." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = SetMilestoneStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { milestoneId, status } = parsed.data;
  if (status === "CANCELLED" && !canManage) {
    return {
      success: false,
      error: "Only an issue manager can cancel a milestone.",
    };
  }

  try {
    const issueId = await withAuditedMutation(
      userActor(session),
      "action_plan.milestone_updated",
      async (tx) => {
        const milestone = await tx.actionPlanMilestone.findFirst({
          where: { id: milestoneId, tenantId },
          select: { id: true, actionPlanId: true, status: true },
        });
        if (!milestone) throw new IssueActionError("Milestone not found.");
        const plan = await loadPlan(tx, tenantId, milestone.actionPlanId);
        if (!canManage && plan.assignedToId !== session.user.id) {
          throw new IssueActionError(
            "Only the plan owner or an issue manager can do this.",
          );
        }
        if (plan.status === "CANCELLED") {
          throw new IssueActionError("The plan is cancelled.");
        }
        if (milestone.status === status) return plan.issueId;
        await tx.actionPlanMilestone.updateMany({
          where: { id: milestoneId, tenantId },
          data: {
            status,
            completedAt: status === "COMPLETED" ? new Date() : null,
            completedById: status === "COMPLETED" ? session.user.id : null,
          },
        });
        await syncIssueProgress(tx, tenantId, plan.issueId, session.user.id);
        return plan.issueId;
      },
    );
    revalidatePath(`/issues/${issueId}`);
    revalidatePath("/issues");
    return { success: true, data: { id: milestoneId } };
  } catch (err) {
    logger.error(
      { error: err, action: "set_milestone_status", tenantId },
      "setMilestoneStatus",
    );
    return {
      success: false,
      error: errorMessage(err, "Could not update the milestone."),
    };
  }
}
