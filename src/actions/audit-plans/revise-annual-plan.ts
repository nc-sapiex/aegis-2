"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import {
  AnnualPlanActionError,
  findAnnualPlanInTx,
  moveAnnualPlanStatus,
} from "@/data-access/annual-plans";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { canTransitionAnnualPlan } from "@/lib/annual-plan-state-machine";
import { AnnualPlanIdSchema, type AnnualPlanIdInput } from "./schemas";

/**
 * Revise an approved annual plan: version n+1 is created as DRAFT
 * (`supersedesId` → version n), the year's quarter rows are repointed to it,
 * and version n becomes SUPERSEDED with its snapshot kept for the record.
 *
 * Engagements already past PLANNED are untouched. PLANNED ones now wait for
 * version n+1's approval (the engagement gate reads the quarter row's
 * current annual plan).
 *
 * Security: audit_plan:submit (AUDIT_MANAGER, CAE) — revising starts a new
 * draft, which is the drafter's job; tenantId from session.
 */
export async function reviseAnnualPlan(input: AnnualPlanIdInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:submit")) {
    return {
      success: false as const,
      error: "You do not have permission to revise the annual audit plan.",
    };
  }

  const parsed = AnnualPlanIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "annual_plan.revised",
      async (tx) => {
        const plan = await findAnnualPlanInTx(
          tx,
          tenantId,
          parsed.data.annualPlanId,
        );

        const check = canTransitionAnnualPlan(
          plan.status,
          "REVISE",
          userRoles,
          {
            actorId: session.user.id,
            submittedById: plan.submittedById,
            engagementCount: 0,
          },
        );
        if (!check.allowed) throw new AnnualPlanActionError(check.reason);

        // Supersede first: the conditional update refuses a second, racing
        // revise before it can create a duplicate version.
        await moveAnnualPlanStatus(tx, tenantId, plan.id, plan.status, {
          status: "SUPERSEDED",
        });

        const next = await tx.annualAuditPlan.create({
          data: {
            tenantId,
            fiscalYear: plan.fiscalYear,
            version: plan.version + 1,
            status: "DRAFT",
            supersedesId: plan.id,
            createdById: session.user.id,
          },
          select: { id: true, version: true },
        });

        const repointed = await tx.auditPlan.updateMany({
          where: { tenantId, annualPlanId: plan.id },
          data: { annualPlanId: next.id },
        });

        return {
          id: next.id,
          version: next.version,
          supersededId: plan.id,
          quarterRows: repointed.count,
        };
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
      { error, action: "revise_annual_plan", tenantId },
      "Failed to revise annual plan",
    );
    return {
      success: false as const,
      error: "Failed to revise the annual plan. Please try again.",
    };
  }
}
