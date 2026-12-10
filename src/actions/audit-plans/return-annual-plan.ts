"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import {
  AnnualPlanActionError,
  findAnnualPlanInTx,
  moveAnnualPlanStatus,
} from "@/data-access/annual-plans";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { canTransitionAnnualPlan } from "@/lib/annual-plan-state-machine";
import { fiscalYearLabel } from "@/lib/fiscal-year";
import { ReturnAnnualPlanSchema, type ReturnAnnualPlanInput } from "./schemas";

/**
 * Return a SUBMITTED annual plan version to its drafter (SUBMITTED → DRAFT).
 *
 * The reason is kept on the version and shown on the status strip. The
 * snapshot is cleared: the next submit freezes a fresh one. Notifies the
 * submitter in-app.
 *
 * Security: audit_plan:approve (CAE); tenantId from session.
 */
export async function returnAnnualPlan(input: ReturnAnnualPlanInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:approve")) {
    return {
      success: false as const,
      error: "You do not have permission to return the annual audit plan.",
    };
  }

  const parsed = ReturnAnnualPlanSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }
  const { annualPlanId, reason } = parsed.data;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "annual_plan.returned",
      async (tx) => {
        const plan = await findAnnualPlanInTx(tx, tenantId, annualPlanId);

        const check = canTransitionAnnualPlan(
          plan.status,
          "RETURN",
          userRoles,
          {
            actorId: session.user.id,
            submittedById: plan.submittedById,
            engagementCount: 0,
          },
          { returnReason: reason },
        );
        if (!check.allowed) throw new AnnualPlanActionError(check.reason);

        await moveAnnualPlanStatus(tx, tenantId, plan.id, "SUBMITTED", {
          status: "DRAFT",
          returnReason: reason,
          snapshot: Prisma.DbNull,
        });

        if (plan.submittedById && plan.submittedById !== session.user.id) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: plan.submittedById,
            type: "annual_plan.returned",
            title: `FY ${fiscalYearLabel(plan.fiscalYear)} audit plan v${plan.version} returned`,
            body: reason,
            href: "/audit-plans",
          });
        }

        return { id: plan.id, status: "DRAFT" as const };
      },
    );

    revalidatePath("/audit-plans");
    return { success: true as const, data: result };
  } catch (error) {
    if (error instanceof AnnualPlanActionError) {
      return { success: false as const, error: error.message };
    }
    logger.error(
      { error, action: "return_annual_plan", tenantId },
      "Failed to return annual plan",
    );
    return {
      success: false as const,
      error: "Failed to return the annual plan. Please try again.",
    };
  }
}
