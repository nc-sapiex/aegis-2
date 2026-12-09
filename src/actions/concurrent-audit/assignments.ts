"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";
import { SaveAssignmentSchema, type SaveAssignmentInput } from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

class AssignmentError extends Error {}

async function guard() {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "concurrent_audit:manage")) {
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

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Assign a concurrent auditor (internal staff or a CA firm's user) to a
 * branch or an HO function, at a weekly or monthly cadence.
 */
export async function saveConcurrentAssignment(
  input: SaveAssignmentInput,
): Promise<Result<{ id: string }>> {
  const { session, error } = await guard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const parsed = SaveAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      v.assignmentId
        ? "concurrent_audit.assignment_updated"
        : "concurrent_audit.assignment_created",
      async (tx) => {
        const auditor = await tx.user.findFirst({
          where: {
            id: v.auditorId,
            tenantId,
            status: "ACTIVE",
            roles: { has: "CONCURRENT_AUDITOR" },
          },
          select: { id: true },
        });
        if (!auditor) {
          throw new AssignmentError(
            "The auditor must be an active user with the Concurrent Auditor role",
          );
        }
        if (v.branchId) {
          const branch = await tx.branch.findFirst({
            where: { id: v.branchId, tenantId },
            select: { id: true },
          });
          if (!branch) throw new AssignmentError("Branch not found");
        }
        const templateCount = await tx.concurrentAuditTemplate.count({
          where: { tenantId, id: { in: v.templateIds }, isActive: true },
        });
        if (templateCount !== new Set(v.templateIds).size) {
          throw new AssignmentError("Choose active scope templates only");
        }

        const data = {
          auditorId: v.auditorId,
          firmName: v.firmName || null,
          firmRegistrationNo: v.firmRegistrationNo || null,
          branchId: v.branchId,
          hoFunction: v.branchId ? null : v.hoFunction,
          periodicity: v.periodicity,
          templateIds: [...new Set(v.templateIds)],
          startDate: day(v.startDate),
          endDate: v.endDate ? day(v.endDate) : null,
        };

        if (v.assignmentId) {
          const existing = await tx.concurrentAuditAssignment.findFirst({
            where: { id: v.assignmentId, tenantId },
            select: {
              id: true,
              periodicity: true,
              _count: { select: { periods: true } },
            },
          });
          if (!existing) throw new AssignmentError("Assignment not found");
          // Periods are keyed on their start date; switching cadence after
          // work exists would orphan them.
          if (
            existing._count.periods > 0 &&
            existing.periodicity !== v.periodicity
          ) {
            throw new AssignmentError(
              "The cadence cannot change once work has been recorded",
            );
          }
          return tx.concurrentAuditAssignment.update({
            where: { id: v.assignmentId },
            data,
            select: { id: true },
          });
        }
        return tx.concurrentAuditAssignment.create({
          data: { tenantId, createdById: session.user.id, ...data },
          select: { id: true },
        });
      },
    );
    revalidatePath("/concurrent-audit");
    revalidatePath("/concurrent-audit/assignments");
    return { success: true, data: saved };
  } catch (err) {
    if (err instanceof AssignmentError) {
      return { success: false, error: err.message };
    }
    logger.error({ err }, "Failed to save concurrent audit assignment");
    return { success: false, error: "Failed to save the assignment" };
  }
}

/** Pause or resume an assignment. History stays. */
export async function setConcurrentAssignmentActive(
  assignmentId: string,
  isActive: boolean,
): Promise<Result<null>> {
  const { session, error } = await guard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const id = z.string().uuid().safeParse(assignmentId);
  if (!id.success) return { success: false, error: "Invalid assignment" };

  try {
    const updated = await withAuditedMutation(
      userActor(session),
      isActive
        ? "concurrent_audit.assignment_resumed"
        : "concurrent_audit.assignment_paused",
      (tx) =>
        tx.concurrentAuditAssignment.updateMany({
          where: { id: id.data, tenantId },
          data: { isActive },
        }),
    );
    if (updated.count === 0) {
      return { success: false, error: "Assignment not found" };
    }
    revalidatePath("/concurrent-audit");
    revalidatePath("/concurrent-audit/assignments");
    return { success: true, data: null };
  } catch (err) {
    logger.error({ err }, "Failed to change concurrent assignment status");
    return { success: false, error: "Failed to update the assignment" };
  }
}
