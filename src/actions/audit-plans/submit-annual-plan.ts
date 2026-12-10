"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import {
  AnnualPlanActionError,
  PLAN_ENGAGEMENT_SELECT,
  findAnnualPlanInTx,
  moveAnnualPlanStatus,
  planEngagementsWhere,
} from "@/data-access/annual-plans";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { canTransitionAnnualPlan } from "@/lib/annual-plan-state-machine";
import {
  buildAnnualPlanSnapshot,
  countsTowardPlan,
} from "@/lib/annual-plan-snapshot";
import { fiscalYearLabel } from "@/lib/fiscal-year";
import { AnnualPlanIdSchema, type AnnualPlanIdInput } from "./schemas";

/**
 * Submit a DRAFT annual plan version to the CAE (DRAFT → SUBMITTED).
 *
 * Freezes the schedule into `snapshot` (branch, quarter, planned dates, RAM
 * score, frequency per engagement): that is what the CAE approves and what
 * "Export for Board" prints. Notifies every active CAE in the tenant except
 * the submitter, in-app only.
 *
 * Security: audit_plan:submit (AUDIT_MANAGER, CAE); tenantId from session.
 */
export async function submitAnnualPlan(input: AnnualPlanIdInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:submit")) {
    return {
      success: false as const,
      error: "You do not have permission to submit the annual audit plan.",
    };
  }

  const parsed = AnnualPlanIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "annual_plan.submitted",
      async (tx) => {
        const plan = await findAnnualPlanInTx(
          tx,
          tenantId,
          parsed.data.annualPlanId,
        );

        const engagements = await tx.auditEngagement.findMany({
          where: planEngagementsWhere(tenantId, plan.id),
          select: PLAN_ENGAGEMENT_SELECT,
        });

        const check = canTransitionAnnualPlan(
          plan.status,
          "SUBMIT",
          userRoles,
          {
            actorId: session.user.id,
            submittedById: plan.submittedById,
            engagementCount: engagements.filter(countsTowardPlan).length,
          },
        );
        if (!check.allowed) throw new AnnualPlanActionError(check.reason);

        const now = new Date();
        const snapshot = buildAnnualPlanSnapshot({
          fiscalYear: plan.fiscalYear,
          version: plan.version,
          takenAt: now,
          engagements,
        });

        await moveAnnualPlanStatus(tx, tenantId, plan.id, "DRAFT", {
          status: "SUBMITTED",
          submittedById: session.user.id,
          submittedAt: now,
          returnReason: null,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        });

        const caes = await tx.user.findMany({
          where: {
            tenantId,
            status: "ACTIVE",
            roles: { has: "CAE" },
            id: { not: session.user.id },
          },
          select: { id: true },
        });
        const label = fiscalYearLabel(plan.fiscalYear);
        for (const cae of caes) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: cae.id,
            type: "annual_plan.submitted",
            title: `FY ${label} audit plan v${plan.version} submitted for approval`,
            body: `${session.user.name} submitted ${snapshot.rows.length} engagements.`,
            href: "/audit-plans",
          });
        }

        return {
          id: plan.id,
          status: "SUBMITTED" as const,
          engagementCount: snapshot.rows.length,
          notified: caes.length,
        };
      },
    );

    revalidatePath("/audit-plans");
    return { success: true as const, data: result };
  } catch (error) {
    if (error instanceof AnnualPlanActionError) {
      return { success: false as const, error: error.message };
    }
    logger.error(
      { error, action: "submit_annual_plan", tenantId },
      "Failed to submit annual plan",
    );
    return {
      success: false as const,
      error: "Failed to submit the annual plan. Please try again.",
    };
  }
}
