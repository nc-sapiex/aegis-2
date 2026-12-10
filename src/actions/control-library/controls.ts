"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  ControlSchema,
  SetControlActiveSchema,
  type ControlInput,
} from "./schemas";
import {
  controlLibraryEnabled,
  MODULE_OFF_ERROR,
  type ActionResult,
} from "./gate";

class ControlError extends Error {}

/**
 * Create or update a control in the library.
 *
 * Requires control_library:manage and the control_library module flag. The
 * linked risk and audit area must belong to the session's tenant.
 */
export async function saveControl(
  input: ControlInput,
): Promise<ActionResult<{ id: string; controlCode: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "control_library:manage")) {
    return { success: false, error: "You cannot manage the control library." };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = ControlSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const control = await withAuditedMutation(
      userActor(session),
      v.controlId ? "control.updated" : "control.created",
      async (tx) => {
        if (v.riskRegisterId) {
          const risk = await tx.riskRegister.findFirst({
            where: { id: v.riskRegisterId, tenantId },
            select: { id: true },
          });
          if (!risk) throw new ControlError("Linked risk not found.");
        }
        if (v.auditAreaId) {
          const area = await tx.auditArea.findFirst({
            where: { id: v.auditAreaId, tenantId },
            select: { id: true },
          });
          if (!area) throw new ControlError("Audit area not found.");
        }

        const data = {
          controlCode: v.controlCode,
          processArea: v.processArea,
          controlObjective: v.controlObjective,
          description: v.description,
          controlType: v.controlType,
          frequency: v.frequency,
          owner: v.owner,
          isKeyControl: v.isKeyControl,
          riskRegisterId: v.riskRegisterId,
          auditAreaId: v.auditAreaId,
          branchTypes: [...new Set(v.branchTypes)],
        };

        if (v.controlId) {
          const existing = await tx.controlLibrary.findFirst({
            where: { id: v.controlId, tenantId },
            select: { id: true },
          });
          if (!existing) throw new ControlError("Control not found.");
          return tx.controlLibrary.update({
            where: { id: v.controlId },
            data,
            select: { id: true, controlCode: true },
          });
        }
        return tx.controlLibrary.create({
          data: { tenantId, ...data },
          select: { id: true, controlCode: true },
        });
      },
    );

    revalidatePath("/controls");
    return { success: true, data: control };
  } catch (error) {
    if (error instanceof ControlError) {
      return { success: false, error: error.message };
    }
    if ((error as { code?: string })?.code === "P2002") {
      return {
        success: false,
        error: "A control with this code already exists.",
      };
    }
    logger.error({ error, action: "save_control", tenantId }, "save failed");
    return { success: false, error: "Could not save the control." };
  }
}

/**
 * Retire or reinstate a control. Controls are never deleted: their test
 * history feeds the effectiveness analytics.
 */
export async function setControlActive(input: {
  controlId: string;
  isActive: boolean;
}): Promise<ActionResult<{ id: string; isActive: boolean }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "control_library:manage")) {
    return { success: false, error: "You cannot manage the control library." };
  }
  if (!(await controlLibraryEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = SetControlActiveSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const control = await withAuditedMutation(
      userActor(session),
      parsed.data.isActive ? "control.reinstated" : "control.retired",
      async (tx) => {
        const existing = await tx.controlLibrary.findFirst({
          where: { id: parsed.data.controlId, tenantId },
          select: { id: true },
        });
        if (!existing) throw new ControlError("Control not found.");
        return tx.controlLibrary.update({
          where: { id: parsed.data.controlId },
          data: { isActive: parsed.data.isActive },
          select: { id: true, isActive: true },
        });
      },
    );
    revalidatePath("/controls");
    return { success: true, data: control };
  } catch (error) {
    if (error instanceof ControlError) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "set_control_active", tenantId },
      "update failed",
    );
    return { success: false, error: "Could not update the control." };
  }
}
