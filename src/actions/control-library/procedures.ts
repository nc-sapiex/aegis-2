"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  RemoveTestProcedureSchema,
  TestProcedureSchema,
  type TestProcedureInput,
} from "./schemas";
import {
  controlLibraryEnabled,
  MODULE_OFF_ERROR,
  type ActionResult,
} from "./gate";

class ProcedureError extends Error {}

/** Create or update a test procedure (design or operating effectiveness) on a control. */
export async function saveTestProcedure(
  input: TestProcedureInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "control_library:manage")) {
    return { success: false, error: "You cannot manage the control library." };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = TestProcedureSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const procedure = await withAuditedMutation(
      userActor(session),
      v.procedureId ? "test_procedure.updated" : "test_procedure.created",
      async (tx) => {
        const control = await tx.controlLibrary.findFirst({
          where: { id: v.controlId, tenantId },
          select: { id: true },
        });
        if (!control) throw new ProcedureError("Control not found.");

        const data = {
          procedureCode: v.procedureCode,
          name: v.name,
          testType: v.testType,
          description: v.description,
          sampleMethodology: v.sampleMethodology ?? null,
          sampleSize: v.sampleSize ?? null,
          sampleGuidance: v.sampleGuidance,
          expectedEvidence: v.expectedEvidence,
          passCriteria: v.passCriteria,
        };

        if (v.procedureId) {
          const existing = await tx.testProcedure.findFirst({
            where: { id: v.procedureId, controlId: v.controlId, tenantId },
            select: { id: true },
          });
          if (!existing) throw new ProcedureError("Test procedure not found.");
          return tx.testProcedure.update({
            where: { id: v.procedureId },
            data,
            select: { id: true },
          });
        }
        return tx.testProcedure.create({
          data: { tenantId, controlId: v.controlId, ...data },
          select: { id: true },
        });
      },
    );
    revalidatePath(`/controls/${v.controlId}`);
    return { success: true, data: procedure };
  } catch (error) {
    if (error instanceof ProcedureError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "save_test_procedure", tenantId },
      "save failed",
    );
    return { success: false, error: "Could not save the test procedure." };
  }
}

/**
 * Remove a test procedure. One already used in a work program is retired
 * instead (isActive false), so engagement records keep their procedure.
 */
export async function removeTestProcedure(input: {
  procedureId: string;
}): Promise<ActionResult<{ id: string; retired: boolean }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "control_library:manage")) {
    return { success: false, error: "You cannot manage the control library." };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = RemoveTestProcedureSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { procedureId } = parsed.data;

  try {
    const outcome = await withAuditedMutation(
      userActor(session),
      "test_procedure.removed",
      async (tx) => {
        const existing = await tx.testProcedure.findFirst({
          where: { id: procedureId, tenantId },
          select: { id: true, controlId: true },
        });
        if (!existing) throw new ProcedureError("Test procedure not found.");

        const used = await tx.workProgramItem.count({
          where: { testProcedureId: procedureId, tenantId },
        });
        if (used > 0) {
          await tx.testProcedure.update({
            where: { id: procedureId },
            data: { isActive: false },
          });
          return {
            id: procedureId,
            controlId: existing.controlId,
            retired: true,
          };
        }
        await tx.testProcedure.delete({ where: { id: procedureId } });
        return {
          id: procedureId,
          controlId: existing.controlId,
          retired: false,
        };
      },
    );
    revalidatePath(`/controls/${outcome.controlId}`);
    return {
      success: true,
      data: { id: outcome.id, retired: outcome.retired },
    };
  } catch (error) {
    if (error instanceof ProcedureError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "remove_test_procedure", tenantId },
      "remove failed",
    );
    return { success: false, error: "Could not remove the test procedure." };
  }
}
