"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import { listDedupCandidates } from "@/data-access/concurrent-audit";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";
import { formatAmount } from "@/lib/format-amount";
import {
  canChangeEntry,
  escalationRecipients,
  isPeriodWithinAssignment,
  parseChecklist,
  periodContaining,
  periodLabel,
  scopeAreaLabel,
  shouldEscalate,
  validateEntry,
  type Periodicity,
} from "@/lib/concurrent-audit-engine";
import { suggestLinks } from "@/lib/concurrent-dedup-engine";
import {
  LinkEntrySchema,
  PeriodRefSchema,
  SaveEntrySchema,
  type LinkEntryInput,
  type PeriodRefInput,
  type SaveEntryInput,
  type SaveEntryResult,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

/** A refusal the user should read; anything else is logged and generic. */
class WorkbenchError extends Error {}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayIso = () => new Date().toISOString().slice(0, 10);

function workbenchPath(assignmentId: string, periodStart: string) {
  return `/concurrent-audit/workbench/${assignmentId}?period=${periodStart}`;
}

async function executorGuard() {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "concurrent_audit:execute")) {
    return { session, error: "Forbidden" } as const;
  }
  if (
    !(await isFeatureEnabled(
      session.user.tenantId,
      MODULE_FLAGS.concurrentAudit,
    ))
  ) {
    return {
      session,
      error: "Concurrent audit is not enabled for this bank",
    } as const;
  }
  return { session, error: null } as const;
}

/**
 * The assignment as the signed-in auditor may work it: their own, active,
 * and the period inside its window and not in the future.
 */
async function loadWorkableAssignment(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  assignmentId: string,
  periodStart: string,
) {
  const assignment = await tx.concurrentAuditAssignment.findFirst({
    where: { id: assignmentId, tenantId, auditorId: userId, isActive: true },
    include: { branch: { select: { code: true, name: true } } },
  });
  if (!assignment) throw new WorkbenchError("Assignment not found");

  const periodicity = assignment.periodicity as Periodicity;
  const period = periodContaining(periodStart, periodicity);
  if (period.start !== periodStart) {
    throw new WorkbenchError("Not the start of a period for this assignment");
  }
  if (
    !isPeriodWithinAssignment(
      period,
      {
        startDate: iso(assignment.startDate),
        endDate: assignment.endDate ? iso(assignment.endDate) : null,
      },
      todayIso(),
    )
  ) {
    throw new WorkbenchError("This period is outside the assignment");
  }
  return { assignment, period, periodicity };
}

async function upsertOpenPeriod(
  tx: Prisma.TransactionClient,
  tenantId: string,
  assignmentId: string,
  period: { start: string; end: string },
) {
  const row = await tx.concurrentAuditPeriod.upsert({
    where: {
      assignmentId_periodStart: {
        assignmentId,
        periodStart: day(period.start),
      },
    },
    create: {
      tenantId,
      assignmentId,
      periodStart: day(period.start),
      periodEnd: day(period.end),
    },
    update: {},
    select: { id: true, status: true, tenantId: true },
  });
  if (row.tenantId !== tenantId) throw new Error("Data isolation violation");
  if (row.status !== "OPEN") {
    throw new WorkbenchError("This period has been submitted");
  }
  return row;
}

/**
 * Record one checkpoint: pass, exception or serious irregularity.
 *
 * Marking a serious irregularity escalates inside the same transaction: an
 * append-only ConcurrentAuditEscalation row stamped by the database clock,
 * and an in-app notification to every active CAE and audit manager (SDD
 * p.60 — RBI requires immediate escalation). An exception on a branch comes
 * back with de-duplication suggestions against open RBIA observations.
 */
export async function saveConcurrentEntry(
  input: SaveEntryInput,
): Promise<Result<SaveEntryResult>> {
  const { session, error } = await executorGuard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const parsed = SaveEntrySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const remarks = v.remarks?.trim() || null;
  const valid = validateEntry({
    status: v.status,
    remarks,
    amount: v.amount,
  });
  if (!valid.ok) return { success: false, error: valid.error };

  try {
    const outcome = await withAuditedMutation(
      userActor(session),
      v.status === "SERIOUS_IRREGULARITY"
        ? "concurrent_audit.serious_irregularity_recorded"
        : "concurrent_audit.entry_recorded",
      async (tx) => {
        const { assignment, period, periodicity } =
          await loadWorkableAssignment(
            tx,
            tenantId,
            session.user.id,
            v.assignmentId,
            v.periodStart,
          );

        if (!assignment.templateIds.includes(v.templateId)) {
          throw new WorkbenchError("Template is not in this assignment");
        }
        const template = await tx.concurrentAuditTemplate.findFirst({
          where: { id: v.templateId, tenantId },
          select: { scopeArea: true, checklistItems: true },
        });
        const checkpoint = template
          ? parseChecklist(template.checklistItems).find(
              (c) => c.code === v.checkpointCode,
            )
          : undefined;
        if (!template || !checkpoint) {
          throw new WorkbenchError("Checkpoint not found");
        }

        const periodRow = await upsertOpenPeriod(
          tx,
          tenantId,
          assignment.id,
          period,
        );

        const existing = await tx.concurrentAuditEntry.findFirst({
          where: {
            tenantId,
            periodId: periodRow.id,
            templateId: v.templateId,
            checkpointCode: v.checkpointCode,
          },
          select: {
            id: true,
            _count: { select: { escalations: true } },
          },
        });
        const alreadyEscalated = (existing?._count.escalations ?? 0) > 0;
        const changeable = canChangeEntry({
          periodStatus: periodRow.status,
          escalated: alreadyEscalated,
        });
        if (!changeable.ok) throw new WorkbenchError(changeable.error);

        const data = {
          status: v.status,
          amountInvolved: v.amount,
          remarks,
          enteredById: session.user.id,
          // A pass carries no RBIA link.
          ...(v.status === "SATISFACTORY"
            ? { linkedObservationId: null, linkedById: null, linkedAt: null }
            : {}),
        };
        const entry = existing
          ? await tx.concurrentAuditEntry.update({
              where: { id: existing.id },
              data,
              select: { id: true, linkedObservationId: true },
            })
          : await tx.concurrentAuditEntry.create({
              data: {
                tenantId,
                periodId: periodRow.id,
                templateId: v.templateId,
                scopeArea: template.scopeArea,
                checkpointCode: checkpoint.code,
                checkpointText: checkpoint.text,
                ...data,
              },
              select: { id: true, linkedObservationId: true },
            });

        let escalated = false;
        if (shouldEscalate({ nextStatus: v.status, alreadyEscalated })) {
          const managers = await tx.user.findMany({
            where: {
              tenantId,
              status: "ACTIVE",
              roles: { hasSome: ["CAE", "AUDIT_MANAGER"] },
            },
            select: { id: true, roles: true, status: true },
          });
          const recipientIds = escalationRecipients(managers);
          const entity = assignment.branch
            ? `${assignment.branch.code} · ${assignment.branch.name}`
            : `HO · ${assignment.hoFunction ?? "Function"}`;
          const amountText =
            v.amount !== null ? ` Amount ${formatAmount(v.amount)}.` : "";
          const summary =
            `${entity}, ${periodLabel(period, periodicity)}: ${scopeAreaLabel(template.scopeArea)} ${checkpoint.code} — ${checkpoint.text}.${amountText} ${remarks ?? ""}`.trim();

          await tx.concurrentAuditEscalation.create({
            data: {
              tenantId,
              entryId: entry.id,
              escalatedById: session.user.id,
              recipientIds,
              summary,
            },
          });
          await createInAppNotifications(
            tx,
            recipientIds.map((recipientId) => ({
              tenantId,
              recipientId,
              type: "concurrent_audit.serious_irregularity",
              title: `Serious irregularity: ${entity}`,
              body: summary,
              href: workbenchPath(assignment.id, period.start),
            })),
          );
          escalated = true;
        }

        return {
          entryId: entry.id,
          escalated,
          branchId: assignment.branchId,
          scopeArea: template.scopeArea,
          checkpointText: checkpoint.text,
          linked: entry.linkedObservationId !== null,
        };
      },
    );

    let suggestions: SaveEntryResult["suggestions"] = [];
    if (v.status !== "SATISFACTORY" && outcome.branchId && !outcome.linked) {
      try {
        const candidates = await listDedupCandidates(
          tenantId,
          outcome.branchId,
        );
        const byId = new Map(candidates.map((c) => [c.id, c]));
        suggestions = suggestLinks(
          {
            branchId: outcome.branchId,
            scopeArea: outcome.scopeArea,
            text: `${outcome.checkpointText} ${remarks ?? ""}`,
            amount: v.amount,
          },
          candidates,
        ).map((s) => ({
          observationId: s.observationId,
          title: byId.get(s.observationId)?.title ?? "",
          status: byId.get(s.observationId)?.status ?? "",
          score: s.score,
          reasons: s.reasons,
        }));
      } catch (err) {
        // Suggestions are advisory; the entry is already saved.
        logger.warn({ err }, "Concurrent de-dup suggestions failed");
      }
    }

    // No revalidatePath: a per-row save must not re-send the page's props,
    // which would reset the workbench's open band and suggestions. The
    // client holds the result; every concurrent audit page is dynamic.
    return {
      success: true,
      data: {
        entryId: outcome.entryId,
        escalated: outcome.escalated,
        suggestions,
      },
    };
  } catch (err: unknown) {
    if (err instanceof WorkbenchError) {
      return { success: false, error: err.message };
    }
    if ((err as { code?: string })?.code === "P2002") {
      return {
        success: false,
        error: "This checkpoint was saved at the same moment elsewhere. Retry.",
      };
    }
    logger.error({ err }, "Failed to save concurrent audit entry");
    return { success: false, error: "Failed to save the entry" };
  }
}

/** Mark every checkpoint not yet entered in the period as satisfactory. */
export async function markRemainingSatisfactory(
  input: PeriodRefInput,
): Promise<Result<{ created: number }>> {
  const { session, error } = await executorGuard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const parsed = PeriodRefSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const created = await withAuditedMutation(
      userActor(session),
      "concurrent_audit.remaining_marked_satisfactory",
      async (tx) => {
        const { assignment, period } = await loadWorkableAssignment(
          tx,
          tenantId,
          session.user.id,
          v.assignmentId,
          v.periodStart,
        );
        const periodRow = await upsertOpenPeriod(
          tx,
          tenantId,
          assignment.id,
          period,
        );
        const templates = await tx.concurrentAuditTemplate.findMany({
          where: { tenantId, id: { in: assignment.templateIds } },
          select: { id: true, scopeArea: true, checklistItems: true },
        });
        const done = await tx.concurrentAuditEntry.findMany({
          where: { tenantId, periodId: periodRow.id },
          select: { templateId: true, checkpointCode: true },
        });
        const doneKeys = new Set(
          done.map((d) => `${d.templateId}:${d.checkpointCode}`),
        );
        const rows = templates.flatMap((t) =>
          parseChecklist(t.checklistItems)
            .filter((c) => !doneKeys.has(`${t.id}:${c.code}`))
            .map((c) => ({
              tenantId,
              periodId: periodRow.id,
              templateId: t.id,
              scopeArea: t.scopeArea,
              checkpointCode: c.code,
              checkpointText: c.text,
              status: "SATISFACTORY" as const,
              enteredById: session.user.id,
            })),
        );
        if (rows.length === 0) return 0;
        const result = await tx.concurrentAuditEntry.createMany({
          data: rows,
          skipDuplicates: true,
        });
        return result.count;
      },
    );
    revalidatePath(`/concurrent-audit/workbench/${v.assignmentId}`);
    return { success: true, data: { created } };
  } catch (err) {
    if (err instanceof WorkbenchError) {
      return { success: false, error: err.message };
    }
    logger.error({ err }, "Failed to mark remaining checkpoints satisfactory");
    return {
      success: false,
      error: "Failed to mark the remaining checkpoints",
    };
  }
}

/** Submit a period once every checkpoint carries a result. */
export async function submitConcurrentPeriod(
  input: PeriodRefInput,
): Promise<Result<null>> {
  const { session, error } = await executorGuard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const parsed = PeriodRefSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "concurrent_audit.period_submitted",
      async (tx) => {
        const { assignment, period } = await loadWorkableAssignment(
          tx,
          tenantId,
          session.user.id,
          v.assignmentId,
          v.periodStart,
        );
        const periodRow = await tx.concurrentAuditPeriod.findFirst({
          where: {
            tenantId,
            assignmentId: assignment.id,
            periodStart: day(period.start),
          },
          select: { id: true, status: true },
        });
        if (!periodRow) throw new WorkbenchError("Nothing recorded yet");
        if (periodRow.status !== "OPEN") {
          throw new WorkbenchError("This period has already been submitted");
        }
        const templates = await tx.concurrentAuditTemplate.findMany({
          where: { tenantId, id: { in: assignment.templateIds } },
          select: { id: true, checklistItems: true },
        });
        // Compare keys, not counts: an entry for a checkpoint since removed
        // from its template must not stand in for one still unanswered.
        const entered = await tx.concurrentAuditEntry.findMany({
          where: { tenantId, periodId: periodRow.id },
          select: { templateId: true, checkpointCode: true },
        });
        const enteredKeys = new Set(
          entered.map((e) => `${e.templateId}:${e.checkpointCode}`),
        );
        const missing = templates.reduce(
          (n, t) =>
            n +
            parseChecklist(t.checklistItems).filter(
              (c) => !enteredKeys.has(`${t.id}:${c.code}`),
            ).length,
          0,
        );
        if (missing > 0) {
          throw new WorkbenchError(
            `${missing} checkpoint(s) still have no result`,
          );
        }
        // Predicated on OPEN so two submits cannot both win.
        const updated = await tx.concurrentAuditPeriod.updateMany({
          where: { id: periodRow.id, tenantId, status: "OPEN" },
          data: {
            status: "SUBMITTED",
            submittedAt: new Date(),
            submittedById: session.user.id,
          },
        });
        if (updated.count === 0) {
          throw new WorkbenchError("This period has already been submitted");
        }
      },
    );
    revalidatePath(`/concurrent-audit/workbench/${v.assignmentId}`);
    revalidatePath("/concurrent-audit");
    return { success: true, data: null };
  } catch (err) {
    if (err instanceof WorkbenchError) {
      return { success: false, error: err.message };
    }
    logger.error({ err }, "Failed to submit concurrent audit period");
    return { success: false, error: "Failed to submit the period" };
  }
}

/**
 * Link an exception to the open RBIA observation it repeats, or clear the
 * link (observationId null). The assigned auditor may do this while the
 * period is open; holders of concurrent_audit:manage at any time.
 */
export async function linkConcurrentEntry(
  input: LinkEntryInput,
): Promise<Result<null>> {
  const session = await getRequiredSession();
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "concurrent_audit:manage");
  if (!canManage && !hasPermission(roles, "concurrent_audit:execute")) {
    return { success: false, error: "Forbidden" };
  }
  const tenantId = session.user.tenantId;
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.concurrentAudit))) {
    return {
      success: false,
      error: "Concurrent audit is not enabled for this bank",
    };
  }

  const parsed = LinkEntrySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      v.observationId
        ? "concurrent_audit.entry_linked"
        : "concurrent_audit.entry_unlinked",
      async (tx) => {
        const entry = await tx.concurrentAuditEntry.findFirst({
          where: { id: v.entryId, tenantId },
          select: {
            id: true,
            status: true,
            period: {
              select: {
                status: true,
                assignment: {
                  select: { id: true, auditorId: true, branchId: true },
                },
              },
            },
          },
        });
        if (!entry) throw new WorkbenchError("Entry not found");
        const { assignment } = entry.period;
        const isAssignee = assignment.auditorId === session.user.id;
        if (!canManage && !(isAssignee && entry.period.status === "OPEN")) {
          throw new WorkbenchError("You cannot change this entry");
        }
        if (entry.status === "SATISFACTORY") {
          throw new WorkbenchError("Only an exception can be linked");
        }
        if (v.observationId) {
          const obs = await tx.observation.findFirst({
            where: {
              id: v.observationId,
              tenantId,
              branchId: assignment.branchId ?? undefined,
              status: { not: "CLOSED" },
            },
            select: { id: true },
          });
          if (!assignment.branchId || !obs) {
            throw new WorkbenchError(
              "Link only to an open observation of the same branch",
            );
          }
        }
        await tx.concurrentAuditEntry.update({
          where: { id: entry.id },
          data: v.observationId
            ? {
                linkedObservationId: v.observationId,
                linkedById: session.user.id,
                linkedAt: new Date(),
              }
            : { linkedObservationId: null, linkedById: null, linkedAt: null },
        });
      },
    );
    // No revalidatePath, as in saveConcurrentEntry: the client updates the row.
    return { success: true, data: null };
  } catch (err) {
    if (err instanceof WorkbenchError) {
      return { success: false, error: err.message };
    }
    logger.error({ err }, "Failed to link concurrent audit entry");
    return { success: false, error: "Failed to update the link" };
  }
}
