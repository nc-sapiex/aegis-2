"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import { requireBranchAssignment } from "@/data-access/access-guards";
import { hasPermission } from "@/lib/permissions";
import { checkItemTransition } from "@/lib/requisition-rules";
import {
  RequisitionError,
  ReviewItemSchema,
  type ActionResult,
} from "./schemas";
import {
  branchHeadIds,
  branchHref,
  failure,
  loadItemContext,
  requireEngagementScope,
  revalidateRequisition,
} from "./shared";

/**
 * The auditor reviews a submitted item: Accepted, or Returned to the branch
 * with a remark saying what to correct. The branch's Branch Heads are told.
 */
export async function reviewRequisitionItem(input: {
  itemId: string;
  status: "ACCEPTED" | "RETURNED";
  remark?: string;
}): Promise<ActionResult<{ itemId: string; status: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:manage")) {
    return {
      success: false,
      error: "You do not have permission to review requisition items.",
    };
  }

  const parsed = ReviewItemSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const remark = parsed.data.remark.trim();

  try {
    const context = await loadItemContext(session, parsed.data.itemId);
    if (!context) return { success: false, error: "Item not found." };

    const scope = await requireEngagementScope(
      session,
      context.requisition.engagementId,
    );
    if (!scope.ok) return { success: false, error: scope.error };

    // Segregation of duties: whoever answers for the branch does not review
    // the branch's answers.
    const branchAssignment = await requireBranchAssignment(
      { userId: session.user.id, tenantId },
      context.requisition.engagement.branchId,
    );
    if (branchAssignment.ok) {
      return {
        success: false,
        error:
          "You are assigned to this branch, so you cannot review its requisition items.",
      };
    }

    const eventType =
      parsed.data.status === "ACCEPTED"
        ? "requisition.item_accepted"
        : "requisition.item_returned";

    await withAuditedMutation(userActor(session), eventType, async (tx) => {
      const item = await tx.dataRequisitionItem.findFirst({
        where: { id: context.id, tenantId },
        select: {
          id: true,
          status: true,
          respondedById: true,
          requisition: { select: { status: true } },
        },
      });
      if (!item) throw new RequisitionError("Item not found.");
      if (item.respondedById === session.user.id) {
        throw new RequisitionError(
          "You answered this item for the branch; a different user must review it.",
        );
      }

      const rule = checkItemTransition({
        side: "auditor",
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
          reviewRemark: remark || null,
          reviewedById: session.user.id,
          reviewedAt: new Date(),
        },
      });
      if (count !== 1) {
        throw new RequisitionError(
          "This item changed while you were reviewing it. Reload and try again.",
        );
      }

      const recipients = await branchHeadIds(
        tx,
        tenantId,
        context.requisition.engagement.branchId,
        session.user.id,
      );
      await createInAppNotifications(
        tx,
        recipients.map((recipientId) => ({
          tenantId,
          recipientId,
          type: eventType,
          title:
            parsed.data.status === "ACCEPTED"
              ? `Requisition item accepted: ${context.title}`
              : `Requisition item returned: ${context.title}`,
          body: remark || null,
          href: branchHref(context.requisition.id),
        })),
      );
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
      "review_requisition_item",
      { itemId: parsed.data.itemId, tenantId },
      "Failed to save the review. Please try again.",
    );
  }
}
