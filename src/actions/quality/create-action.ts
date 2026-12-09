"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { requireTenantRefs, TenantRefError } from "@/data-access/tenant-refs";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { isGap, isQaRating } from "@/lib/qa-assessment-engine";
import { CreateQaActionSchema, type CreateQaActionInput } from "./schemas";

type Result =
  { success: true; data: { id: string } } | { success: false; error: string };

/**
 * Raise an improvement action against a QA gap (a criterion rated partially
 * or does-not-conform). The owner is notified in the same transaction.
 */
export async function createQaImprovementAction(
  input: CreateQaActionInput,
): Promise<Result> {
  const parsed = CreateQaActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "qa_assessment:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage quality assessments.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.quality))) {
    return { success: false, error: "Quality management is not enabled." };
  }

  const { assessmentId, title, ownerId, targetDate } = parsed.data;
  const target = new Date(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) {
    return { success: false, error: "Choose a target date" };
  }

  const row = await prismaForTenant(tenantId).qaSelfAssessment.findFirst({
    where: { id: assessmentId, tenantId },
    select: { cycleId: true, criterionCode: true, response: true },
  });
  if (!row || !row.cycleId) {
    return { success: false, error: "Criterion not found." };
  }
  if (!isQaRating(row.response) || !isGap(row.response)) {
    return {
      success: false,
      error: "Raise actions only against a criterion rated as a gap.",
    };
  }
  const cycleId = row.cycleId;

  try {
    const action = await withAuditedMutation(
      userActor(session),
      "quality.action_created",
      async (tx) => {
        await requireTenantRefs(tx, tenantId, { userId: ownerId });
        const created = await tx.qaImprovementAction.create({
          data: {
            tenantId,
            cycleId,
            assessmentId,
            title,
            description: parsed.data.description || null,
            ownerId,
            targetDate: target,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        if (ownerId !== session.user.id) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: ownerId,
            type: "quality.action_assigned",
            title: `QA improvement action assigned: ${title}`,
            body: `Criterion ${row.criterionCode ?? ""}, target ${targetDate}.`,
            href: `/quality/cycles/${cycleId}`,
          });
        }
        return created;
      },
    );
    revalidatePath("/quality");
    revalidatePath(`/quality/cycles/${cycleId}`);
    return { success: true, data: { id: action.id } };
  } catch (error) {
    if (error instanceof TenantRefError) {
      return { success: false, error: "Owner not found." };
    }
    console.error("createQaImprovementAction failed", error);
    return { success: false, error: "The action could not be saved." };
  }
}
