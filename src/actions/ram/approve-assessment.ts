"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission, type Role } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { needsMatrixRecompute } from "@/lib/ram-risk-matrix";
import { AssessmentIdSchema } from "./schemas";

/**
 * Approve a computed RAM assessment.
 * Security: Requires ram:approve permission (CAE only).
 * Maker-checker: Approver cannot be the same as the computer.
 * Side effects: Publishes the matrix rating, compositeScore and
 * auditFrequency onto Branch, which annual planning and analytics read as the official risk cache.
 */
export async function approveRamAssessment(input: { assessmentId: string }) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "ram:approve")) {
    return {
      success: false as const,
      error: "You do not have permission to approve RAM assessments.",
    };
  }

  const parsed = AssessmentIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "ram_assessment.approved",
      async (tx) => {
        const assessment = await tx.ramAssessment.findFirst({
          where: { id: parsed.data.assessmentId, tenantId },
        });

        if (!assessment) {
          throw new Error("Assessment not found");
        }
        if (assessment.status !== "COMPUTED") {
          throw new Error("Only computed assessments can be approved");
        }
        // Maker-checker: approver ≠ computer
        if (assessment.computedById === session.user.id) {
          throw new Error(
            "The person who computed the assessment cannot approve it",
          );
        }
        if (
          assessment.compositeScore == null ||
          assessment.auditFrequency == null
        ) {
          throw new Error("Assessment has no computed score");
        }
        if (needsMatrixRecompute(assessment)) {
          throw new Error(
            "This assessment was computed before the risk matrix was added. Compute it again, then approve it.",
          );
        }

        const updated = await tx.ramAssessment.update({
          where: { id: assessment.id },
          data: {
            status: "APPROVED",
            approvedById: session.user.id,
            approvedAt: new Date(),
          },
        });

        await tx.branch.update({
          where: { id: assessment.branchId },
          data: {
            ramScore: assessment.compositeScore,
            auditFrequency: assessment.auditFrequency,
            ramRating: assessment.riskCategory,
            ramRiskIncreasing:
              assessment.businessRiskTrend === "INCREASING" ||
              assessment.controlRiskTrend === "INCREASING",
          },
        });

        return updated;
      },
    );

    revalidatePath("/ram");
    return {
      success: true as const,
      data: { id: result.id, status: "APPROVED" },
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to approve RAM assessment.";
    logger.error(
      { error, action: "approve_ram_assessment", tenantId },
      message,
    );
    return { success: false as const, error: message };
  }
}
