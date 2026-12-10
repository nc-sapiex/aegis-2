"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/permissions";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { logger } from "@/lib/logger";
import {
  AddParaActionSchema,
  UpdateParaActionSchema,
  type AddParaActionInput,
  type UpdateParaActionInput,
} from "./schemas";
import {
  errorMessage,
  regulatoryModuleGate,
  FORBIDDEN,
  paraTitle,
  type ActionResult,
} from "./shared";

/**
 * Map a para to an action: owner department and/or branch, optional named
 * officer and target date, optionally riding on an existing Observation or
 * ComplianceItem. Every referenced id is re-checked against the tenant
 * inside the transaction.
 */
export async function addParaAction(
  input: AddParaActionInput,
): Promise<ActionResult<{ id: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = AddParaActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const created = await withAuditedMutation(
      userActor(session),
      "regulatory_para_action.created",
      async (tx) => {
        const para = await tx.regulatoryObservation.findFirst({
          where: { id: v.regulatoryObservationId, tenantId },
          select: {
            id: true,
            referenceNo: true,
            paraNo: true,
            atrStatus: true,
          },
        });
        if (!para) throw new Error("Para not found.");
        if (para.atrStatus === "ACCEPTED") {
          throw new Error("This para is closed; reopen it to add actions.");
        }

        if (v.ownerBranchId) {
          const branch = await tx.branch.findFirst({
            where: { id: v.ownerBranchId, tenantId },
            select: { id: true },
          });
          if (!branch) throw new Error("Branch not found.");
        }
        if (v.ownerUserId) {
          const user = await tx.user.findFirst({
            where: { id: v.ownerUserId, tenantId, status: "ACTIVE" },
            select: { id: true },
          });
          if (!user) throw new Error("Owner not found.");
        }
        if (v.linkedObservationId) {
          const obs = await tx.observation.findFirst({
            where: { id: v.linkedObservationId, tenantId },
            select: { id: true },
          });
          if (!obs) throw new Error("Linked observation not found.");
        }
        if (v.linkedComplianceItemId) {
          const item = await tx.complianceItem.findFirst({
            where: { id: v.linkedComplianceItemId, tenantId },
            select: { id: true },
          });
          if (!item) throw new Error("Linked compliance item not found.");
        }

        const action = await tx.regulatoryParaAction.create({
          data: {
            tenantId,
            regulatoryObservationId: para.id,
            description: v.description,
            ownerDepartment: v.ownerDepartment,
            ownerBranchId: v.ownerBranchId,
            ownerUserId: v.ownerUserId,
            targetDate: v.targetDate,
            linkedObservationId: v.linkedObservationId,
            linkedComplianceItemId: v.linkedComplianceItemId,
            createdById: session.user.id,
          },
          select: { id: true },
        });

        if (v.ownerUserId && v.ownerUserId !== session.user.id) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: v.ownerUserId,
            type: "regulatory.para_action_assigned",
            title: `Action assigned on ${paraTitle(para)}`,
            body: v.description,
            href: `/regulatory/${para.id}`,
          });
        }
        return action;
      },
    );
    revalidatePath(`/regulatory/${v.regulatoryObservationId}`);
    revalidatePath("/regulatory");
    return { success: true, data: created };
  } catch (error) {
    logger.error({ error, tenantId }, "addParaAction failed");
    return {
      success: false,
      error: errorMessage(error, "Could not add the action."),
    };
  }
}

/** Move a para action between Open, In progress and Done. */
export async function updateParaActionStatus(
  input: UpdateParaActionInput,
): Promise<ActionResult<{ id: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = UpdateParaActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const paraId = await withAuditedMutation(
      userActor(session),
      "regulatory_para_action.updated",
      async (tx) => {
        const action = await tx.regulatoryParaAction.findFirst({
          where: { id: v.id, tenantId },
          select: { id: true, regulatoryObservationId: true },
        });
        if (!action) throw new Error("Action not found.");
        await tx.regulatoryParaAction.updateMany({
          where: { id: action.id, tenantId },
          data: {
            status: v.status,
            completedAt: v.status === "DONE" ? new Date() : null,
            ...(v.completionNote !== undefined
              ? { completionNote: v.completionNote || null }
              : {}),
          },
        });
        return action.regulatoryObservationId;
      },
    );
    revalidatePath(`/regulatory/${paraId}`);
    return { success: true, data: { id: v.id } };
  } catch (error) {
    logger.error({ error, tenantId }, "updateParaActionStatus failed");
    return {
      success: false,
      error: errorMessage(error, "Could not update the action."),
    };
  }
}
