"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { requireBranchAssignment } from "@/data-access/access-guards";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { checkItemTransition } from "@/lib/requisition-rules";
import {
  RequisitionError,
  RespondItemSchema,
  type ActionResult,
} from "./schemas";
import {
  auditorHref,
  failure,
  loadItemContext,
  revalidateRequisition,
} from "./shared";

/**
 * The branch answers one item: Submitted (files attached beforehand, or the
 * record handed over in person) or Not available (remark required). Only a
 * Branch Head assigned to the engagement's branch may answer.
 */
export async function respondToRequisitionItem(input: {
  itemId: string;
  status: "SUBMITTED" | "NOT_AVAILABLE";
  remark?: string;
}): Promise<ActionResult<{ itemId: string; status: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:respond")) {
    return {
      success: false,
      error: "Only a Branch Head can answer a requisition.",
    };
  }

  const parsed = RespondItemSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const remark = parsed.data.remark.trim();

  try {
    const context = await loadItemContext(session, parsed.data.itemId);
    if (!context || context.requisition.status === "DRAFT") {
      return { success: false, error: "Item not found." };
    }

    const branchGuard = await requireBranchAssignment(
      { userId: session.user.id, tenantId },
      context.requisition.engagement.branchId,
    );
    if (!branchGuard.ok) return { success: false, error: branchGuard.error };

    const eventType =
      parsed.data.status === "SUBMITTED"
        ? "requisition.item_submitted"
        : "requisition.item_marked_not_available";

    await withAuditedMutation(userActor(session), eventType, async (tx) => {
      const item = await tx.dataRequisitionItem.findFirst({
        where: { id: context.id, tenantId },
        select: {
          id: true,
          status: true,
          requisition: { select: { status: true } },
        },
      });
      if (!item) throw new RequisitionError("Item not found.");

      const rule = checkItemTransition({
        side: "branch",
        requisitionStatus: item.requisition.status,
        from: item.status,
        to: parsed.data.status,
        remark,
      });
      if (!rule.ok) throw new RequisitionError(rule.error);

      const { count } = await tx.dataRequisitionItem.updateMany({
        where: { id: item.id, tenantId, status: item.status },
        data: {
          status: parsed.data.status,
          branchRemark: remark || null,
          respondedById: session.user.id,
          respondedAt: new Date(),
        },
      });
      if (count !== 1) {
        throw new RequisitionError(
          "This item changed while you were answering it. Reload and try again.",
        );
      }

      const auditor = context.requisition.sentById;
      if (auditor && auditor !== session.user.id) {
        const branch = context.requisition.engagement.branch?.name ?? "Branch";
        await createInAppNotification(tx, {
          tenantId,
          recipientId: auditor,
          type: eventType,
          title:
            parsed.data.status === "SUBMITTED"
              ? `${branch} submitted: ${context.title}`
              : `${branch} marked not available: ${context.title}`,
          body: remark || null,
          href: auditorHref(context.requisition.engagementId),
        });
      }
    });

    revalidateRequisition(
      context.requisition.engagementId,
      context.requisition.id,
    );
    return {
      success: true,
      data: { itemId: context.id, status: parsed.data.status },
    };
  } catch (error) {
    return failure(
      error,
      "respond_requisition_item",
      { itemId: parsed.data.itemId, tenantId },
      "Failed to save your answer. Please try again.",
    );
  }
}
