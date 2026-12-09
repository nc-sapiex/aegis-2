"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  QA_ACTION_STATUS_LABELS,
  canTransitionAction,
} from "@/lib/qa-assessment-engine";
import {
  UpdateQaActionStatusSchema,
  type UpdateQaActionStatusInput,
} from "./schemas";

type Result = { success: true } | { success: false; error: string };

/**
 * Move an improvement action through Open → In progress → Completed (or
 * Cancelled). QA managers may update any action; an owner holding
 * qa_assessment:read may update their own.
 */
export async function updateQaActionStatus(
  input: UpdateQaActionStatusInput,
): Promise<Result> {
  const parsed = UpdateQaActionStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const session = await getRequiredSession();
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "qa_assessment:manage");
  if (!canManage && !hasPermission(roles, "qa_assessment:read")) {
    return {
      success: false,
      error: "You do not have permission to update quality actions.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.quality))) {
    return { success: false, error: "Quality management is not enabled." };
  }

  const { actionId, status } = parsed.data;
  const closureNote = parsed.data.closureNote || null;
  const action = await prismaForTenant(tenantId).qaImprovementAction.findFirst({
    where: { id: actionId, tenantId },
    select: { status: true, ownerId: true, cycleId: true },
  });
  if (!action) return { success: false, error: "Action not found." };
  if (!canManage && action.ownerId !== session.user.id) {
    return {
      success: false,
      error: "Only the action owner or a QA manager can update this action.",
    };
  }
  if (!canTransitionAction(action.status, status)) {
    return {
      success: false,
      error: `An action cannot move from ${QA_ACTION_STATUS_LABELS[action.status]} to ${QA_ACTION_STATUS_LABELS[status]}.`,
    };
  }
  if ((status === "COMPLETED" || status === "CANCELLED") && !closureNote) {
    return {
      success: false,
      error: "Record what was done, or why the action is cancelled.",
    };
  }

  await withAuditedMutation(
    userActor(session),
    "quality.action_status_changed",
    async (tx) => {
      await tx.qaImprovementAction.update({
        where: { id: actionId, tenantId },
        data: {
          status,
          closureNote:
            status === "COMPLETED" || status === "CANCELLED"
              ? closureNote
              : undefined,
          completedAt: status === "COMPLETED" ? new Date() : null,
        },
      });
    },
  );

  revalidatePath("/quality");
  revalidatePath(`/quality/cycles/${action.cycleId}`);
  return { success: true };
}
