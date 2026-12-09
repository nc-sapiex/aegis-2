"use server";

import { revalidatePath } from "next/cache";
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
import { AnnualPlanIdSchema, type AnnualPlanIdInput } from "./schemas";

/**
 * Approve a SUBMITTED annual plan version (SUBMITTED → APPROVED).
 *
 * Maker-checker: the approver is not the submitter. From here PLANNED
 * engagements under this version may move to TEAM_ASSIGNED. Notifies the
 * submitter in-app.
 *
 * Security: audit_plan:approve (CAE); tenantId from session.
 */
export async function approveAnnualPlan(input: AnnualPlanIdInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:approve")) {
    return {
      success: false as const,
      error: "You do not have permission to approve the annual audit plan.",
    };
  }

  const parsed = AnnualPlanIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "annual_plan.approved",
      async (tx) => {
        const plan = await findAnnualPlanInTx(
          tx,
          tenantId,
          parsed.data.annualPlanId,
        );

        const check = canTransitionAnnualPlan(
          plan.status,
          "APPROVE",
          userRoles,
          {
            actorId: session.user.id,
            submittedById: plan.submittedById,
            engagementCount: 0,
          },
        );
        if (!check.allowed) throw new AnnualPlanActionError(check.reason);

        await moveAnnualPlanStatus(tx, tenantId, plan.id, "SUBMITTED", {
          status: "APPROVED",
          approvedById: session.user.id,
          approvedAt: new Date(),
          returnReason: null,
        });

        if (plan.submittedById) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: plan.submittedById,
            type: "annual_plan.approved",
            title: `FY ${fiscalYearLabel(plan.fiscalYear)} audit plan v${plan.version} approved`,
            body: `Approved by ${session.user.name}. Record the ACB resolution next.`,
            href: "/audit-plans",
          });
        }

        return { id: plan.id, status: "APPROVED" as const };
      },
    );

    revalidatePath("/audit-plans");
    revalidatePath("/audit-execution");
    return { success: true as const, data: result };
  } catch (error) {
    if (error instanceof AnnualPlanActionError) {
      return { success: false as const, error: error.message };
    }
    logger.error(
      { error, action: "approve_annual_plan", tenantId },
      "Failed to approve annual plan",
    );
    return {
      success: false as const,
      error: "Failed to approve the annual plan. Please try again.",
    };
  }
}
