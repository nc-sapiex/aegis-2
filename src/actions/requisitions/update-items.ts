"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { canChangeItems } from "@/lib/requisition-rules";
import {
  AddItemSchema,
  RequisitionError,
  UpdateDraftSchema,
  isPastDueDate,
  parseDueDate,
  type ActionResult,
} from "./schemas";
import {
  branchHeadIds,
  branchHref,
  failure,
  loadRequisitionContext,
  requireEngagementScope,
  revalidateRequisition,
} from "./shared";

/**
 * Save a draft requisition: its due date and the whole item list, in order.
 * Only a DRAFT may be edited this way; the branch has seen nothing yet, and
 * draft items carry no files (uploads open only after sending).
 */
export async function updateRequisitionDraft(input: {
  requisitionId: string;
  dueDate: string;
  items: { title: string; description?: string }[];
}): Promise<ActionResult<{ itemCount: number }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage requisitions.",
    };
  }

  const parsed = UpdateDraftSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const dueDate = parseDueDate(parsed.data.dueDate);
  if (isPastDueDate(dueDate, new Date())) {
    return { success: false, error: "The due date has already passed." };
  }

  try {
    const context = await loadRequisitionContext(
      session,
      parsed.data.requisitionId,
    );
    if (!context) return { success: false, error: "Requisition not found." };
    const scope = await requireEngagementScope(session, context.engagementId);
    if (!scope.ok) return { success: false, error: scope.error };

    const saved = await withAuditedMutation(
      userActor(session),
      "requisition.draft_updated",
      async (tx) => {
        const requisition = await tx.dataRequisition.findFirst({
          where: { id: parsed.data.requisitionId, tenantId },
          select: { id: true, status: true, engagementId: true },
        });
        if (!requisition) throw new RequisitionError("Requisition not found.");

        const rule = canChangeItems({
          status: requisition.status,
          change: "edit",
        });
        if (!rule.ok) throw new RequisitionError(rule.error);

        // Conditional on DRAFT so a concurrent send cannot be overtaken.
        const { count } = await tx.dataRequisition.updateMany({
          where: { id: requisition.id, tenantId, status: "DRAFT" },
          data: { dueDate },
        });
        if (count !== 1) {
          throw new RequisitionError("This requisition has already been sent.");
        }

        await tx.dataRequisitionItem.deleteMany({
          where: { requisitionId: requisition.id, tenantId },
        });
        if (parsed.data.items.length > 0) {
          await tx.dataRequisitionItem.createMany({
            data: parsed.data.items.map((item, index) => ({
              tenantId,
              requisitionId: requisition.id,
              sortOrder: index + 1,
              title: item.title,
              description: item.description || null,
            })),
          });
        }
        return requisition;
      },
    );

    revalidateRequisition(saved.engagementId, saved.id);
    return { success: true, data: { itemCount: parsed.data.items.length } };
  } catch (error) {
    return failure(
      error,
      "update_requisition_draft",
      { requisitionId: parsed.data.requisitionId, tenantId },
      "Failed to save the requisition. Please try again.",
    );
  }
}

/**
 * Add one item. Works on a draft and on a sent requisition (after sending,
 * the list only grows); the branch is told about an item added after send.
 */
export async function addRequisitionItem(input: {
  requisitionId: string;
  item: { title: string; description?: string };
}): Promise<ActionResult<{ itemId: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage requisitions.",
    };
  }

  const parsed = AddItemSchema.safeParse(input);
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

    const added = await withAuditedMutation(
      userActor(session),
      "requisition.item_added",
      async (tx) => {
        const requisition = await tx.dataRequisition.findFirst({
          where: { id: parsed.data.requisitionId, tenantId },
          select: {
            id: true,
            status: true,
            engagementId: true,
            engagement: {
              select: { branchId: true, branch: { select: { name: true } } },
            },
          },
        });
        if (!requisition) throw new RequisitionError("Requisition not found.");

        const rule = canChangeItems({
          status: requisition.status,
          change: "add",
        });
        if (!rule.ok) throw new RequisitionError(rule.error);

        const last = await tx.dataRequisitionItem.aggregate({
          where: { requisitionId: requisition.id, tenantId },
          _max: { sortOrder: true },
        });
        const item = await tx.dataRequisitionItem.create({
          data: {
            tenantId,
            requisitionId: requisition.id,
            sortOrder: (last._max.sortOrder ?? 0) + 1,
            title: parsed.data.item.title,
            description: parsed.data.item.description || null,
          },
          select: { id: true },
        });

        if (requisition.status === "SENT") {
          const recipients = await branchHeadIds(
            tx,
            tenantId,
            requisition.engagement.branchId,
            session.user.id,
          );
          await createInAppNotifications(
            tx,
            recipients.map((recipientId) => ({
              tenantId,
              recipientId,
              type: "requisition.item_added",
              title: `New requisition item: ${parsed.data.item.title}`,
              body: requisition.engagement.branch?.name ?? null,
              href: branchHref(requisition.id),
            })),
          );
        }

        return { itemId: item.id, requisition };
      },
    );

    revalidateRequisition(added.requisition.engagementId, added.requisition.id);
    return { success: true, data: { itemId: added.itemId } };
  } catch (error) {
    return failure(
      error,
      "add_requisition_item",
      { requisitionId: parsed.data.requisitionId, tenantId },
      "Failed to add the item. Please try again.",
    );
  }
}
