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
import { formatDate } from "@/lib/utils";
import {
  RecordBoardApprovalSchema,
  type RecordBoardApprovalInput,
} from "./schemas";

/**
 * Record the Audit Committee of the Board's resolution on an APPROVED
 * version (APPROVED → BOARD_APPROVED). The resolution reference and date lock
 * the version; changing it afterwards means revising it. Notifies the
 * submitter in-app.
 *
 * Security: audit_plan:approve (CAE); tenantId from session.
 */
export async function recordBoardApproval(input: RecordBoardApprovalInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:approve")) {
    return {
      success: false as const,
      error: "You do not have permission to record ACB approval.",
    };
  }

  const parsed = RecordBoardApprovalSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }
  const { annualPlanId, resolutionRef, resolutionDate } = parsed.data;

  // A calendar date: stored in a @db.Date column, so pin it to UTC midnight.
  const boardApprovedAt = new Date(`${resolutionDate}T00:00:00.000Z`);
  if (Number.isNaN(boardApprovedAt.getTime())) {
    return {
      success: false as const,
      error: "Enter the date of the ACB resolution.",
    };
  }
  // One day of slack: the date is a UTC midnight, so "today" picked in IST
  // before 05:30 would otherwise read as tomorrow.
  if (boardApprovedAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return {
      success: false as const,
      error: "The ACB resolution date cannot be in the future.",
    };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "annual_plan.board_approved",
      async (tx) => {
        const plan = await findAnnualPlanInTx(tx, tenantId, annualPlanId);

        const check = canTransitionAnnualPlan(
          plan.status,
          "RECORD_BOARD_APPROVAL",
          userRoles,
          {
            actorId: session.user.id,
            submittedById: plan.submittedById,
            engagementCount: 0,
          },
          { boardResolutionRef: resolutionRef, boardApprovedAt },
        );
        if (!check.allowed) throw new AnnualPlanActionError(check.reason);

        await moveAnnualPlanStatus(tx, tenantId, plan.id, "APPROVED", {
          status: "BOARD_APPROVED",
          boardResolutionRef: resolutionRef,
          boardApprovedAt,
          boardRecordedById: session.user.id,
        });

        if (plan.submittedById && plan.submittedById !== session.user.id) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: plan.submittedById,
            type: "annual_plan.board_approved",
            title: `FY ${fiscalYearLabel(plan.fiscalYear)} audit plan v${plan.version} approved by the ACB`,
            body: `Resolution ${resolutionRef} of ${formatDate(boardApprovedAt)}.`,
            href: "/audit-plans",
          });
        }

        return { id: plan.id, status: "BOARD_APPROVED" as const };
      },
    );

    revalidatePath("/audit-plans");
    return { success: true as const, data: result };
  } catch (error) {
    if (error instanceof AnnualPlanActionError) {
      return { success: false as const, error: error.message };
    }
    logger.error(
      { error, action: "record_board_approval", tenantId },
      "Failed to record ACB approval",
    );
    return {
      success: false as const,
      error: "Failed to record ACB approval. Please try again.",
    };
  }
}
