"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  canRaiseObservation,
  selectProceduresForEngagement,
  validateWorkProgramUpdate,
} from "@/lib/work-program-engine";
import {
  GenerateWorkProgramSchema,
  RaiseObservationSchema,
  RemoveWorkProgramItemSchema,
  UpdateWorkProgramItemSchema,
  type GenerateWorkProgramInput,
  type RaiseObservationInput,
  type UpdateWorkProgramItemInput,
} from "./schemas";
import {
  canPlanWorkProgram,
  controlLibraryEnabled,
  isTenantWideOverseer,
  MODULE_OFF_ERROR,
  type ActionResult,
} from "./gate";

class WorkProgramError extends Error {}

/** Engagements in these states are closed to work-program changes. */
const CLOSED_STATUSES = new Set(["COMPLETED", "CANCELLED"]);

function workProgramPath(engagementId: string) {
  return `/audit-execution/${engagementId}/rbia/work-program`;
}

/**
 * Load the engagement inside the transaction and check the actor may work on
 * it: same tenant, still open, and (unless a tenant-wide overseer) on the
 * audit team or the assignee of the item being touched.
 */
async function loadOpenEngagement(
  tx: Prisma.TransactionClient,
  args: {
    tenantId: string;
    engagementId: string;
    userId: string;
    overseer: boolean;
    assigneeId?: string | null;
  },
) {
  const engagement = await tx.auditEngagement.findFirst({
    where: { id: args.engagementId, tenantId: args.tenantId },
    select: {
      id: true,
      status: true,
      branchId: true,
      auditAreaId: true,
      auditNumber: true,
      branch: { select: { type: true, name: true } },
    },
  });
  if (!engagement) throw new WorkProgramError("Engagement not found.");
  if (CLOSED_STATUSES.has(engagement.status)) {
    throw new WorkProgramError(
      "This engagement is closed; its work program can no longer change.",
    );
  }
  if (!args.overseer && args.assigneeId !== args.userId) {
    const member = await tx.auditTeamMember.findFirst({
      where: {
        engagementId: args.engagementId,
        userId: args.userId,
        tenantId: args.tenantId,
      },
      select: { id: true },
    });
    if (!member) {
      throw new WorkProgramError(
        "You are not on the audit team for this engagement.",
      );
    }
  }
  return engagement;
}

async function assertAssignable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  engagementId: string,
  userId: string,
) {
  const member = await tx.auditTeamMember.findFirst({
    where: { engagementId, userId, tenantId },
    select: { id: true },
  });
  if (!member) {
    throw new WorkProgramError(
      "Assign work only to members of this engagement's audit team.",
    );
  }
}

/**
 * Generate (or extend) the standard work program for an engagement.
 *
 * Selects active controls for the chosen process areas that apply to the
 * engagement's branch type and audit area; key controls are always included.
 * Creates one PENDING WorkProgramItem per active test procedure not already
 * in the program, so running it twice adds nothing.
 */
export async function generateWorkProgram(
  input: GenerateWorkProgramInput,
): Promise<
  ActionResult<{
    created: number;
    controls: number;
    mandatoryKeyControls: number;
  }>
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;

  if (
    !hasPermission(roles, "work_program:execute") ||
    !canPlanWorkProgram(roles)
  ) {
    return {
      success: false,
      error:
        "Only the lead auditor or audit manager can generate a work program.",
    };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = GenerateWorkProgramSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { engagementId, processAreas } = parsed.data;

  try {
    const outcome = await withAuditedMutation(
      userActor(session),
      "work_program.generated",
      async (tx) => {
        const engagement = await loadOpenEngagement(tx, {
          tenantId,
          engagementId,
          userId: session.user.id,
          overseer: isTenantWideOverseer(roles),
        });

        const [controls, existing] = await Promise.all([
          tx.controlLibrary.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ processArea: "asc" }, { controlCode: "asc" }],
            select: {
              id: true,
              processArea: true,
              isActive: true,
              isKeyControl: true,
              auditAreaId: true,
              branchTypes: true,
              testProcedures: {
                where: { tenantId },
                orderBy: [{ testType: "asc" }, { createdAt: "asc" }],
                select: { id: true, isActive: true },
              },
            },
          }),
          tx.workProgramItem.findMany({
            where: { tenantId, engagementId },
            select: { testProcedureId: true },
          }),
        ]);

        const selection = selectProceduresForEngagement(
          controls.map((c) => ({ ...c, procedures: c.testProcedures })),
          {
            processAreas,
            branchType: engagement.branch?.type ?? null,
            auditAreaId: engagement.auditAreaId,
            existingProcedureIds: existing.map((e) => e.testProcedureId),
          },
        );

        if (selection.procedureIds.length > 0) {
          await tx.workProgramItem.createMany({
            data: selection.procedureIds.map((testProcedureId) => ({
              tenantId,
              engagementId,
              testProcedureId,
              status: "PENDING",
            })),
            skipDuplicates: true,
          });
        }

        return {
          created: selection.procedureIds.length,
          controls: selection.controlIds.length,
          mandatoryKeyControls: selection.mandatoryKeyControlIds.length,
        };
      },
    );
    revalidatePath(workProgramPath(engagementId));
    return { success: true, data: outcome };
  } catch (error) {
    if (error instanceof WorkProgramError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "generate_work_program", tenantId },
      "generation failed",
    );
    return { success: false, error: "Could not generate the work program." };
  }
}

/**
 * Record execution of one work-program item: assignee, status, conclusion
 * (effective / ineffective / not tested), finding, sample size and evidence
 * link. Reassignment needs planning rights; the new assignee is notified.
 */
export async function updateWorkProgramItem(
  input: UpdateWorkProgramItemInput,
): Promise<
  ActionResult<{ id: string; status: string; result: string | null }>
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;

  if (!hasPermission(roles, "work_program:execute")) {
    return { success: false, error: "You cannot execute work programs." };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = UpdateWorkProgramItemSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  const check = validateWorkProgramUpdate({
    status: v.status,
    result: v.result,
    findings: v.findings,
    workpaperRef: v.workpaperRef,
    actualSampleSize: v.actualSampleSize,
  });
  if (!check.ok) return { success: false, error: check.error };

  try {
    const { item, engagementId } = await withAuditedMutation(
      userActor(session),
      v.result ? "work_program.item_concluded" : "work_program.item_updated",
      async (tx) => {
        const existing = await tx.workProgramItem.findFirst({
          where: { id: v.itemId, tenantId },
          select: {
            id: true,
            engagementId: true,
            assignedToId: true,
            completedAt: true,
            raisedObservationId: true,
            testProcedure: {
              select: {
                name: true,
                controlId: true,
                control: { select: { controlCode: true } },
              },
            },
          },
        });
        if (!existing)
          throw new WorkProgramError("Work-program item not found.");

        await loadOpenEngagement(tx, {
          tenantId,
          engagementId: existing.engagementId,
          userId: session.user.id,
          overseer: isTenantWideOverseer(roles),
          assigneeId: existing.assignedToId,
        });

        if (existing.raisedObservationId && v.result !== "INEFFECTIVE") {
          throw new WorkProgramError(
            "An observation was raised from this test; its ineffective conclusion stays.",
          );
        }

        const reassigned = v.assignedToId !== existing.assignedToId;
        if (reassigned) {
          if (!canPlanWorkProgram(roles)) {
            throw new WorkProgramError(
              "Only the lead auditor or audit manager can reassign work.",
            );
          }
          if (v.assignedToId) {
            await assertAssignable(
              tx,
              tenantId,
              existing.engagementId,
              v.assignedToId,
            );
          }
        }

        const completedAt =
          v.status === "COMPLETED" || v.status === "NOT_APPLICABLE"
            ? (existing.completedAt ?? new Date())
            : null;

        const updated = await tx.workProgramItem.update({
          where: { id: existing.id },
          data: {
            assignedToId: v.assignedToId,
            status: v.status,
            result: v.result,
            findings: v.findings,
            workpaperRef: v.workpaperRef,
            actualSampleSize: v.actualSampleSize,
            completedAt,
          },
          select: { id: true, status: true, result: true },
        });

        if (v.result) {
          // Keep the library's last-tested date current for the register.
          await tx.controlLibrary.updateMany({
            where: { id: existing.testProcedure.controlId, tenantId },
            data: { lastTestedDate: completedAt ?? new Date() },
          });
        }

        if (
          reassigned &&
          v.assignedToId &&
          v.assignedToId !== session.user.id
        ) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: v.assignedToId,
            type: "work_program.assigned",
            title: `Control test assigned: ${existing.testProcedure.control.controlCode}`,
            body: existing.testProcedure.name,
            href: workProgramPath(existing.engagementId),
          });
        }

        return { item: updated, engagementId: existing.engagementId };
      },
    );
    revalidatePath(workProgramPath(engagementId));
    return { success: true, data: item };
  } catch (error) {
    if (error instanceof WorkProgramError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "update_work_program_item", tenantId },
      "update failed",
    );
    return { success: false, error: "Could not save the test." };
  }
}

/** Drop a not-yet-started item from the program (lead auditor customisation). */
export async function removeWorkProgramItem(input: {
  itemId: string;
}): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;

  if (
    !hasPermission(roles, "work_program:execute") ||
    !canPlanWorkProgram(roles)
  ) {
    return {
      success: false,
      error: "Only the lead auditor or audit manager can change the program.",
    };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = RemoveWorkProgramItemSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const engagementId = await withAuditedMutation(
      userActor(session),
      "work_program.item_removed",
      async (tx) => {
        const existing = await tx.workProgramItem.findFirst({
          where: { id: parsed.data.itemId, tenantId },
          select: { id: true, engagementId: true, status: true, result: true },
        });
        if (!existing)
          throw new WorkProgramError("Work-program item not found.");
        if (existing.status !== "PENDING" || existing.result) {
          throw new WorkProgramError(
            "Only tests not yet started can be removed; mark it not applicable instead.",
          );
        }
        await loadOpenEngagement(tx, {
          tenantId,
          engagementId: existing.engagementId,
          userId: session.user.id,
          overseer: isTenantWideOverseer(roles),
        });
        await tx.workProgramItem.delete({ where: { id: existing.id } });
        return existing.engagementId;
      },
    );
    revalidatePath(workProgramPath(engagementId));
    return { success: true, data: { id: parsed.data.itemId } };
  } catch (error) {
    if (error instanceof WorkProgramError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "remove_work_program_item", tenantId },
      "remove failed",
    );
    return { success: false, error: "Could not remove the test." };
  }
}

/**
 * Raise a DRAFT observation from a completed, ineffective control test.
 *
 * The observation takes its description from the test's finding and its
 * branch, audit area and engagement from the engagement; the auditor picks
 * module, severity, pertains-to, title and recommendation. One observation
 * per item. Observation and its timeline row are audited tables, so this
 * runs inside withAuditedMutation with the item link in the same transaction.
 */
export async function raiseObservationFromWorkProgramItem(
  input: RaiseObservationInput,
): Promise<ActionResult<{ observationId: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;

  if (
    !hasPermission(roles, "observation:create") ||
    !hasPermission(roles, "work_program:execute")
  ) {
    return {
      success: false,
      error: "You cannot raise observations from control tests.",
    };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = RaiseObservationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const { observationId, engagementId } = await withAuditedMutation(
      userActor(session),
      "observation.created",
      async (tx) => {
        const item = await tx.workProgramItem.findFirst({
          where: { id: v.itemId, tenantId },
          select: {
            id: true,
            engagementId: true,
            assignedToId: true,
            status: true,
            result: true,
            findings: true,
            workpaperRef: true,
            raisedObservationId: true,
            testProcedure: {
              select: {
                name: true,
                control: {
                  select: { controlCode: true, controlObjective: true },
                },
              },
            },
          },
        });
        if (!item) throw new WorkProgramError("Work-program item not found.");
        if (!canRaiseObservation(item)) {
          throw new WorkProgramError(
            item.raisedObservationId
              ? "An observation was already raised from this test."
              : "Raise an observation only from a completed, ineffective test.",
          );
        }

        const engagement = await loadOpenEngagement(tx, {
          tenantId,
          engagementId: item.engagementId,
          userId: session.user.id,
          overseer: isTenantWideOverseer(roles),
          assigneeId: item.assignedToId,
        });

        const auditModule = await tx.auditModule.findFirst({
          where: { id: v.moduleId, tenantId, isActive: true },
          select: { id: true },
        });
        if (!auditModule) throw new WorkProgramError("Audit module not found.");

        const control = item.testProcedure.control;
        const description = [
          `Control ${control.controlCode} was tested and found ineffective.`,
          control.controlObjective
            ? `Control objective: ${control.controlObjective}`
            : null,
          `Test: ${item.testProcedure.name}`,
          `Finding: ${item.findings ?? ""}`,
          item.workpaperRef ? `Evidence: ${item.workpaperRef}` : null,
        ]
          .filter(Boolean)
          .join("\n\n");

        const observation = await tx.observation.create({
          data: {
            tenantId,
            title: v.title,
            description,
            recommendation: v.recommendation,
            severity: v.severity,
            pertainsTo: v.pertainsTo,
            moduleId: auditModule.id,
            status: "DRAFT",
            version: 1,
            branchId: engagement.branchId,
            auditAreaId: engagement.auditAreaId,
            engagementId: engagement.id,
            createdById: session.user.id,
          },
          select: { id: true },
        });

        await tx.observationTimeline.create({
          data: {
            tenantId,
            observationId: observation.id,
            event: "created",
            newValue: "DRAFT",
            comment: `Raised from ineffective control test ${control.controlCode}`,
            createdById: session.user.id,
          },
        });

        await tx.workProgramItem.update({
          where: { id: item.id },
          data: { raisedObservationId: observation.id },
        });

        return {
          observationId: observation.id,
          engagementId: item.engagementId,
        };
      },
    );
    revalidatePath(workProgramPath(engagementId));
    revalidatePath("/findings");
    return { success: true, data: { observationId } };
  } catch (error) {
    if (error instanceof WorkProgramError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "raise_observation_from_work_program", tenantId },
      "raise failed",
    );
    return { success: false, error: "Could not raise the observation." };
  }
}
