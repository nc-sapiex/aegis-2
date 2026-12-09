"use server";

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { getRequisitionTemplate } from "@/data-access/requisitions";
import { hasPermission } from "@/lib/permissions";
import { canStartRequisition } from "@/lib/requisition-rules";
import {
  CreateFromTemplateSchema,
  RequisitionError,
  isPastDueDate,
  parseDueDate,
  type ActionResult,
} from "./schemas";
import {
  failure,
  requireEngagementScope,
  revalidateRequisition,
} from "./shared";

/**
 * Start the engagement's requisition as a DRAFT, pre-filled from the tenant's
 * template (or the standard UCB list). One requisition per engagement.
 */
export async function createRequisitionFromTemplate(input: {
  engagementId: string;
  dueDate: string;
}): Promise<ActionResult<{ requisitionId: string; itemCount: number }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage requisitions.",
    };
  }

  const parsed = CreateFromTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const dueDate = parseDueDate(parsed.data.dueDate);
  if (isPastDueDate(dueDate, new Date())) {
    return { success: false, error: "The due date has already passed." };
  }

  try {
    const scope = await requireEngagementScope(
      session,
      parsed.data.engagementId,
    );
    if (!scope.ok) return { success: false, error: scope.error };

    const template = await getRequisitionTemplate(session);

    const created = await withAuditedMutation(
      userActor(session),
      "requisition.created",
      async (tx) => {
        const engagement = await tx.auditEngagement.findFirst({
          where: { id: parsed.data.engagementId, tenantId },
          select: { id: true, status: true, branchId: true },
        });
        if (!engagement) throw new RequisitionError("Engagement not found.");

        const rule = canStartRequisition({
          engagementStatus: engagement.status,
          branchId: engagement.branchId,
        });
        if (!rule.ok) throw new RequisitionError(rule.error);

        const existing = await tx.dataRequisition.findFirst({
          where: { engagementId: engagement.id, tenantId },
          select: { id: true },
        });
        if (existing) {
          throw new RequisitionError(
            "This engagement already has a requisition.",
          );
        }

        const requisition = await tx.dataRequisition.create({
          data: {
            tenantId,
            engagementId: engagement.id,
            dueDate,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        if (template.length > 0) {
          await tx.dataRequisitionItem.createMany({
            data: template.map((item, index) => ({
              tenantId,
              requisitionId: requisition.id,
              sortOrder: index + 1,
              title: item.title,
              description: item.description || null,
            })),
          });
        }
        return { requisitionId: requisition.id, engagementId: engagement.id };
      },
    );

    revalidateRequisition(created.engagementId, created.requisitionId);
    return {
      success: true,
      data: {
        requisitionId: created.requisitionId,
        itemCount: template.length,
      },
    };
  } catch (error) {
    return failure(
      error,
      "create_requisition",
      { engagementId: parsed.data.engagementId, tenantId },
      "Failed to start the requisition. Please try again.",
    );
  }
}
