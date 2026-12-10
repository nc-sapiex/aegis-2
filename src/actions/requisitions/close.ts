"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { canCloseRequisition } from "@/lib/requisition-rules";
import {
  RequisitionError,
  RequisitionIdSchema,
  type ActionResult,
} from "./schemas";
import {
  failure,
  loadRequisitionContext,
  requireEngagementScope,
  revalidateRequisition,
} from "./shared";

/** Close a sent requisition once every item is accepted or not available. */
export async function closeRequisition(input: {
  requisitionId: string;
}): Promise<ActionResult<{ requisitionId: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage requisitions.",
    };
  }

  const parsed = RequisitionIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const context = await loadRequisitionContext(
      session,
      parsed.data.requisitionId,
    );
    if (!context) return { success: false, error: "Requisition not found." };
    const scope = await requireEngagementScope(session, context.engagementId);
    if (!scope.ok) return { success: false, error: scope.error };

    const closed = await withAuditedMutation(
      userActor(session),
      "requisition.closed",
      async (tx) => {
        const requisition = await tx.dataRequisition.findFirst({
          where: { id: parsed.data.requisitionId, tenantId },
          select: {
            id: true,
            status: true,
            engagementId: true,
            items: { select: { status: true } },
          },
        });
        if (!requisition) throw new RequisitionError("Requisition not found.");

        const rule = canCloseRequisition({
          status: requisition.status,
          items: requisition.items,
        });
        if (!rule.ok) throw new RequisitionError(rule.error);

        const { count } = await tx.dataRequisition.updateMany({
          where: { id: requisition.id, tenantId, status: "SENT" },
          data: {
            status: "CLOSED",
            closedAt: new Date(),
            closedById: session.user.id,
          },
        });
        if (count !== 1) {
          throw new RequisitionError("This requisition is already closed.");
        }
        return requisition;
      },
    );

    revalidateRequisition(closed.engagementId, closed.id);
    return { success: true, data: { requisitionId: closed.id } };
  } catch (error) {
    return failure(
      error,
      "close_requisition",
      { requisitionId: parsed.data.requisitionId, tenantId },
      "Failed to close the requisition. Please try again.",
    );
  }
}
