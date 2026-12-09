"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission, type Role } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  canRequestClosure,
  canTransitionIssue,
  isIssueStatus,
  type IssueStatus,
} from "@/lib/issue-state-machine";
import {
  formatIssueCode,
  nextIssueSeq,
  summariseIssueClosure,
  type ActionPlanStatus,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";
import {
  AcceptRiskSchema,
  AssignIssueOwnerSchema,
  CreateIssueSchema,
  DecideClosureSchema,
  PromoteObservationSchema,
  RequestClosureSchema,
  type AcceptRiskInput,
  type AssignIssueOwnerInput,
  type CreateIssueInput,
  type DecideClosureInput,
  type IssueActionResult,
  type PromoteObservationInput,
  type RequestClosureInput,
} from "./schemas";
import {
  IssueActionError,
  MODULE_OFF,
  errorMessage,
  issuesSession,
} from "./progress";

/**
 * Issue register writes (SDD M12). Every action: session → issue:* permission
 * → module flag → Zod → withAuditedMutation. Notifications are written on the
 * same transaction.
 */

async function nextIssueCode(
  tx: Prisma.TransactionClient,
  tenantId: string,
  year: number,
): Promise<string> {
  const last = await tx.issue.findFirst({
    where: { tenantId, issueCode: { startsWith: `ISS-${year}-` } },
    orderBy: { issueCode: "desc" },
    select: { issueCode: true },
  });
  return formatIssueCode(year, nextIssueSeq(last?.issueCode ?? null, year));
}

/** Owner must be an active user of this tenant who can read issues. */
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

async function notifyIssueOwner(
  tx: Prisma.TransactionClient,
  tenantId: string,
  issue: { id: string; issueCode: string | null; title: string },
  ownerId: string,
  actorId: string,
) {
  if (ownerId === actorId) return;
  await createInAppNotification(tx, {
    tenantId,
    recipientId: ownerId,
    type: "issue.assigned",
    title: issue.issueCode
      ? `You own issue ${issue.issueCode}`
      : "You own a new issue",
    body: issue.title,
    href: `/issues/${issue.id}`,
  });
}

// ─── createIssue ────────────────────────────────────────────────────────────

export async function createIssue(
  input: CreateIssueInput,
): Promise<IssueActionResult<{ id: string; issueCode: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { success: false, error: "You cannot manage issues." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };

  const parsed = CreateIssueSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const issue = await withAuditedMutation(
      userActor(session),
      "issue.created",
      async (tx) => {
        if (v.ownerId) await assertOwner(tx, tenantId, v.ownerId);
        const issueCode = await nextIssueCode(
          tx,
          tenantId,
          new Date().getUTCFullYear(),
        );
        const created = await tx.issue.create({
          data: {
            tenantId,
            issueCode,
            title: v.title,
            description: v.description,
            source: v.source,
            sourceReference: v.sourceReference || null,
            issueType: v.issueType,
            severity: v.severity,
            rootCause: v.rootCause || null,
            riskTheme: v.riskTheme || null,
            ownerId: v.ownerId ?? null,
            dueDate: v.dueDate ?? null,
            raisedById: session.user.id,
            status: "OPEN",
          },
          select: { id: true, issueCode: true, title: true },
        });
        if (v.ownerId) {
          await notifyIssueOwner(
            tx,
            tenantId,
            created,
            v.ownerId,
            session.user.id,
          );
        }
        return { id: created.id, issueCode };
      },
    );
    revalidatePath("/issues");
    return { success: true, data: issue };
  } catch (error) {
    logger.error({ error, action: "create_issue", tenantId }, "createIssue");
    return {
      success: false,
      error: errorMessage(error, "Could not create the issue."),
    };
  }
}

// ─── promoteObservationToIssue ──────────────────────────────────────────────

/**
 * Raise an issue from an internal-audit observation, linked to it. One issue
 * per observation. The observation's assignee becomes owner when they can
 * read issues; otherwise the issue starts unowned.
 */
export async function promoteObservationToIssue(
  input: PromoteObservationInput,
): Promise<IssueActionResult<{ id: string; issueCode: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (
    !hasPermission(session.user.roles, "issue:manage") ||
    !hasPermission(session.user.roles, "observation:read")
  ) {
    return {
      success: false,
      error: "You cannot raise issues from observations.",
    };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };

  const parsed = PromoteObservationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const issue = await withAuditedMutation(
      userActor(session),
      "issue.promoted_from_observation",
      async (tx) => {
        const obs = await tx.observation.findFirst({
          where: { id: parsed.data.observationId, tenantId },
          select: {
            id: true,
            title: true,
            description: true,
            recommendation: true,
            severity: true,
            dueDate: true,
            riskCategory: true,
            assignedTo: { select: { id: true, roles: true, status: true } },
          },
        });
        if (!obs) throw new IssueActionError("Observation not found.");

        const existing = await tx.issue.findFirst({
          where: { tenantId, observationId: obs.id },
          select: { issueCode: true },
        });
        if (existing) {
          throw new IssueActionError(
            existing.issueCode
              ? `This observation is already issue ${existing.issueCode}.`
              : "This observation already has an issue.",
          );
        }

        const ownerId =
          obs.assignedTo &&
          obs.assignedTo.status === "ACTIVE" &&
          hasPermission(obs.assignedTo.roles as Role[], "issue:read")
            ? obs.assignedTo.id
            : null;
        const issueCode = await nextIssueCode(
          tx,
          tenantId,
          new Date().getUTCFullYear(),
        );
        const created = await tx.issue.create({
          data: {
            tenantId,
            issueCode,
            title: obs.title.slice(0, 200),
            description: `${obs.description}\n\nRecommendation: ${obs.recommendation}`,
            source: "INTERNAL_AUDIT",
            issueType: "CONTROL_DEFICIENCY",
            severity: obs.severity,
            riskTheme: obs.riskCategory,
            observationId: obs.id,
            ownerId,
            dueDate: obs.dueDate,
            raisedById: session.user.id,
            status: "OPEN",
          },
          select: { id: true, issueCode: true, title: true },
        });
        if (ownerId) {
          await notifyIssueOwner(
            tx,
            tenantId,
            created,
            ownerId,
            session.user.id,
          );
        }
        return { id: created.id, issueCode };
      },
    );
    revalidatePath("/issues");
    revalidatePath(`/findings/${parsed.data.observationId}`);
    return { success: true, data: issue };
  } catch (error) {
    logger.error(
      { error, action: "promote_observation_to_issue", tenantId },
      "promoteObservationToIssue",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not raise the issue."),
    };
  }
}

// ─── assignIssueOwner ───────────────────────────────────────────────────────

export async function assignIssueOwner(
  input: AssignIssueOwnerInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { success: false, error: "You cannot manage issues." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = AssignIssueOwnerSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { issueId, ownerId } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "issue.owner_assigned",
      async (tx) => {
        const issue = await tx.issue.findFirst({
          where: { id: issueId, tenantId },
          select: {
            id: true,
            issueCode: true,
            title: true,
            status: true,
            ownerId: true,
          },
        });
        if (!issue) throw new IssueActionError("Issue not found.");
        if (issue.status === "CLOSED" || issue.status === "ACCEPTED_RISK") {
          throw new IssueActionError("A finished issue cannot be reassigned.");
        }
        if (issue.ownerId === ownerId) return;
        await assertOwner(tx, tenantId, ownerId);
        await tx.issue.updateMany({
          where: { id: issueId, tenantId },
          data: { ownerId },
        });
        await notifyIssueOwner(tx, tenantId, issue, ownerId, session.user.id);
      },
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: issueId } };
  } catch (error) {
    logger.error(
      { error, action: "assign_issue_owner", tenantId },
      "assignIssueOwner",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not assign the owner."),
    };
  }
}

// ─── Closure maker-checker ──────────────────────────────────────────────────

async function loadForClosure(
  tx: Prisma.TransactionClient,
  tenantId: string,
  issueId: string,
) {
  const issue = await tx.issue.findFirst({
    where: { id: issueId, tenantId },
    select: {
      id: true,
      status: true,
      ownerId: true,
      raisedById: true,
      issueCode: true,
      title: true,
      closureRequestedById: true,
      actionPlans: {
        where: { tenantId },
        select: {
          status: true,
          milestones: {
            where: { tenantId },
            select: { weightPct: true, status: true, targetDate: true },
          },
        },
      },
    },
  });
  if (!issue) throw new IssueActionError("Issue not found.");
  const status = (
    isIssueStatus(issue.status) ? issue.status : "OPEN"
  ) as IssueStatus;
  const summary = summariseIssueClosure(
    issue.actionPlans.map((p) => ({
      status: p.status as ActionPlanStatus,
      milestones: p.milestones.map((m) => ({
        ...m,
        status: m.status as MilestoneStatus,
      })),
    })),
  );
  return { issue, status, summary };
}

/** Maker step: ask for closure once every active plan is complete. */
export async function requestIssueClosure(
  input: RequestClosureInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { success: false, error: "You cannot manage issues." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = RequestClosureSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { issueId, remarks } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "issue.closure_requested",
      async (tx) => {
        const { issue, status, summary } = await loadForClosure(
          tx,
          tenantId,
          issueId,
        );
        const check = canRequestClosure(status, {
          canManage: true,
          readyForClosure: summary.readyForClosure,
          closureRequestedById: issue.closureRequestedById,
        });
        if (!check.allowed) throw new IssueActionError(check.reason);
        const { count } = await tx.issue.updateMany({
          where: { id: issueId, tenantId, closureRequestedById: null, status },
          data: {
            closureRequestedById: session.user.id,
            closureRequestedAt: new Date(),
            closureRemarks: remarks,
          },
        });
        if (count !== 1)
          throw new IssueActionError("The issue changed; reload and retry.");
      },
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: issueId } };
  } catch (error) {
    logger.error(
      { error, action: "request_issue_closure", tenantId },
      "requestIssueClosure",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not request closure."),
    };
  }
}

/** Checker step: a different user (not the requester, not the owner) closes. */
export async function approveIssueClosure(
  input: DecideClosureInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { success: false, error: "You cannot manage issues." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = DecideClosureSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { issueId } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "issue.closed",
      async (tx) => {
        const { issue, status, summary } = await loadForClosure(
          tx,
          tenantId,
          issueId,
        );
        const check = canTransitionIssue(status, "CLOSED", {
          actorId: session.user.id,
          canManage: true,
          canAcceptRisk: false,
          ownerId: issue.ownerId,
          closureRequestedById: issue.closureRequestedById,
          readyForClosure: summary.readyForClosure,
        });
        if (!check.allowed) throw new IssueActionError(check.reason);
        const { count } = await tx.issue.updateMany({
          where: {
            id: issueId,
            tenantId,
            status,
            closureRequestedById: issue.closureRequestedById,
          },
          data: {
            status: "CLOSED",
            closedAt: new Date(),
            closedById: session.user.id,
          },
        });
        if (count !== 1)
          throw new IssueActionError("The issue changed; reload and retry.");
        const recipients = new Set(
          [issue.ownerId, issue.closureRequestedById].filter(
            (id): id is string => !!id && id !== session.user.id,
          ),
        );
        for (const recipientId of recipients) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId,
            type: "issue.closed",
            title: issue.issueCode
              ? `Issue ${issue.issueCode} closed`
              : "Issue closed",
            body: issue.title,
            href: `/issues/${issue.id}`,
          });
        }
      },
      parsed.data.remarks || "Closure verified",
    );
    revalidatePath(`/issues/${issueId}`);
    revalidatePath("/issues");
    return { success: true, data: { id: issueId } };
  } catch (error) {
    logger.error(
      { error, action: "approve_issue_closure", tenantId },
      "approveIssueClosure",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not close the issue."),
    };
  }
}

/** Checker sends the closure request back; the issue stays where it was. */
export async function rejectIssueClosure(
  input: DecideClosureInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:manage")) {
    return { success: false, error: "You cannot manage issues." };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = DecideClosureSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { issueId } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "issue.closure_rejected",
      async (tx) => {
        const { issue } = await loadForClosure(tx, tenantId, issueId);
        if (!issue.closureRequestedById) {
          throw new IssueActionError("No closure request is pending.");
        }
        if (issue.closureRequestedById === session.user.id) {
          throw new IssueActionError(
            "You requested this closure; a different user must decide it.",
          );
        }
        await tx.issue.updateMany({
          where: { id: issueId, tenantId },
          data: {
            closureRequestedById: null,
            closureRequestedAt: null,
            closureRemarks: null,
          },
        });
        await createInAppNotification(tx, {
          tenantId,
          recipientId: issue.closureRequestedById,
          type: "issue.closure_rejected",
          title: `Closure of ${issue.issueCode ?? "an issue"} sent back`,
          body: parsed.data.remarks || issue.title,
          href: `/issues/${issue.id}`,
        });
      },
      parsed.data.remarks || undefined,
    );
    revalidatePath(`/issues/${issueId}`);
    return { success: true, data: { id: issueId } };
  } catch (error) {
    logger.error(
      { error, action: "reject_issue_closure", tenantId },
      "rejectIssueClosure",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not send the request back."),
    };
  }
}

// ─── acceptIssueRisk ────────────────────────────────────────────────────────

export async function acceptIssueRisk(
  input: AcceptRiskInput,
): Promise<IssueActionResult<{ id: string }>> {
  const { session, enabled } = await issuesSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "issue:accept_risk")) {
    return {
      success: false,
      error: "Only a risk acceptor can accept an issue's risk.",
    };
  }
  if (!enabled) return { success: false, error: MODULE_OFF };
  const parsed = AcceptRiskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { issueId, justification } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "issue.risk_accepted",
      async (tx) => {
        const { issue, status, summary } = await loadForClosure(
          tx,
          tenantId,
          issueId,
        );
        const check = canTransitionIssue(status, "ACCEPTED_RISK", {
          actorId: session.user.id,
          canManage: hasPermission(session.user.roles, "issue:manage"),
          canAcceptRisk: true,
          ownerId: issue.ownerId,
          closureRequestedById: issue.closureRequestedById,
          readyForClosure: summary.readyForClosure,
          justification,
        });
        if (!check.allowed) throw new IssueActionError(check.reason);
        const { count } = await tx.issue.updateMany({
          where: { id: issueId, tenantId, status },
          data: {
            status: "ACCEPTED_RISK",
            residualRiskAccepted: true,
            acceptedById: session.user.id,
            acceptedAt: new Date(),
            acceptanceReason: justification,
            closureRequestedById: null,
            closureRequestedAt: null,
            closureRemarks: null,
          },
        });
        if (count !== 1)
          throw new IssueActionError("The issue changed; reload and retry.");
      },
      justification,
    );
    revalidatePath(`/issues/${issueId}`);
    revalidatePath("/issues");
    return { success: true, data: { id: issueId } };
  } catch (error) {
    logger.error(
      { error, action: "accept_issue_risk", tenantId },
      "acceptIssueRisk",
    );
    return {
      success: false,
      error: errorMessage(error, "Could not accept the risk."),
    };
  }
}
