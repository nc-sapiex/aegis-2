"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createNotification } from "@/data-access/notifications";
import { getBranchHeadRecipients } from "@/data-access/requisitions";
import { hasPermission } from "@/lib/permissions";
import { canSendRequisition } from "@/lib/requisition-rules";
import { formatDate } from "@/lib/utils";
import { logger } from "@/lib/logger";
import {
  RequisitionError,
  RequisitionIdSchema,
  isPastDueDate,
  type ActionResult,
} from "./schemas";
import {
  failure,
  loadRequisitionContext,
  requireEngagementScope,
  revalidateRequisition,
} from "./shared";

/**
 * Send a draft requisition to the branch. Locks the list (items may only be
 * added from here on) and notifies every active Branch Head assigned to the
 * engagement's branch.
 *
 * createNotification queues the REQUISITION_SENT email and owns the matching
 * in-app row, so nothing here writes the bell row for this event. It opens
 * its own transaction, so it runs after the send has committed; a failed
 * notification never un-sends the requisition.
 */
export async function sendRequisition(input: {
  requisitionId: string;
}): Promise<ActionResult<{ notified: number }>> {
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

  let sent: {
    id: string;
    engagementId: string;
    branchId: string;
    branchName: string;
    dueDate: Date;
    itemCount: number;
  };
  try {
    const context = await loadRequisitionContext(
      session,
      parsed.data.requisitionId,
    );
    if (!context) return { success: false, error: "Requisition not found." };
    const scope = await requireEngagementScope(session, context.engagementId);
    if (!scope.ok) return { success: false, error: scope.error };

    sent = await withAuditedMutation(
      userActor(session),
      "requisition.sent",
      async (tx) => {
        const requisition = await tx.dataRequisition.findFirst({
          where: { id: parsed.data.requisitionId, tenantId },
          select: {
            id: true,
            status: true,
            dueDate: true,
            engagementId: true,
            engagement: {
              select: {
                status: true,
                branchId: true,
                branch: { select: { name: true } },
              },
            },
          },
        });
        if (!requisition) throw new RequisitionError("Requisition not found.");

        const itemCount = await tx.dataRequisitionItem.count({
          where: { requisitionId: requisition.id, tenantId },
        });

        const rule = canSendRequisition({
          status: requisition.status,
          itemCount,
          engagementStatus: requisition.engagement.status,
          branchId: requisition.engagement.branchId,
        });
        if (!rule.ok) throw new RequisitionError(rule.error);
        if (isPastDueDate(requisition.dueDate, new Date())) {
          throw new RequisitionError(
            "The due date has already passed. Set a new due date before sending.",
          );
        }

        const { count } = await tx.dataRequisition.updateMany({
          where: { id: requisition.id, tenantId, status: "DRAFT" },
          data: {
            status: "SENT",
            sentAt: new Date(),
            sentById: session.user.id,
          },
        });
        if (count !== 1) {
          throw new RequisitionError("This requisition has already been sent.");
        }

        return {
          id: requisition.id,
          engagementId: requisition.engagementId,
          branchId: requisition.engagement.branchId!,
          branchName: requisition.engagement.branch?.name ?? "",
          dueDate: requisition.dueDate,
          itemCount,
        };
      },
    );
  } catch (error) {
    return failure(
      error,
      "send_requisition",
      { requisitionId: parsed.data.requisitionId, tenantId },
      "Failed to send the requisition. Please try again.",
    );
  }

  revalidateRequisition(sent.engagementId, sent.id);

  let notified = 0;
  try {
    const recipients = await getBranchHeadRecipients(session, sent.branchId);
    for (const recipient of recipients) {
      if (recipient.id === session.user.id) continue;
      try {
        await createNotification(session, {
          recipientId: recipient.id,
          type: "REQUISITION_SENT",
          payload: {
            requisitionId: sent.id,
            engagementId: sent.engagementId,
            branchName: sent.branchName,
            dueDate: formatDate(sent.dueDate),
            itemCount: sent.itemCount,
            recipientName: recipient.name,
          },
        });
        notified++;
      } catch (error) {
        logger.error(
          {
            error,
            action: "queue_requisition_sent",
            requisitionId: sent.id,
            recipientId: recipient.id,
          },
          "Failed to queue requisition notification",
        );
      }
    }
  } catch (error) {
    logger.error(
      { error, action: "load_requisition_recipients", requisitionId: sent.id },
      "Failed to load requisition recipients",
    );
  }

  return { success: true, data: { notified } };
}
