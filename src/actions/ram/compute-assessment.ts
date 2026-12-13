"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission, type Role } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { areAllActiveParametersScored } from "@/lib/ram-engine";
import {
  computeRamMatrix,
  savedGroupScores,
  toGroupScoreInput,
} from "@/lib/ram-risk-matrix";
import { detectRepeatFindingsForBranch } from "@/lib/repeat-finding-detector";
import { AssessmentIdSchema } from "./schemas";

const SCORES_WITH_CONFIG = {
  include: {
    paramConfig: { select: { code: true, weight: true, category: true } },
  },
} as const;

/**
 * Rate a RAM assessment from the business × control risk matrix.
 * Reads saved scores, runs the computation engine, updates the assessment.
 * Security: Requires ram:create permission.
 * Does not publish Branch.ramScore — that happens on CAE approval, which
 * is the gate the RAM page labels "Ready for Audit Planning".
 */
export async function computeRamAssessment(input: { assessmentId: string }) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "ram:create")) {
    return {
      success: false as const,
      error: "You do not have permission to compute RAM assessments.",
    };
  }

  const parsed = AssessmentIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "ram_assessment.computed",
      async (tx) => {
        // Load assessment with scores and param configs
        const assessment = await tx.ramAssessment.findFirst({
          where: { id: parsed.data.assessmentId, tenantId },
          include: { scores: SCORES_WITH_CONFIG },
        });

        if (!assessment) {
          throw new Error("Assessment not found");
        }
        if (assessment.status === "APPROVED") {
          throw new Error("Cannot re-compute an approved assessment");
        }

        const activeParams = await tx.ramParameterConfig.findMany({
          where: { tenantId, isActive: true },
          select: { id: true },
        });
        const activeParamIds = activeParams.map((p) => p.id);
        const scoredParamIds = assessment.scores.map(
          (s: { paramConfigId: string }) => s.paramConfigId,
        );
        if (!areAllActiveParametersScored(activeParamIds, scoredParamIds)) {
          throw new Error("Please score all parameters before computing.");
        }

        const activeIdSet = new Set(activeParamIds);
        // Prepare score inputs for engine — ignore deactivated params
        const scoreInputs = assessment.scores
          .filter((s) => activeIdSet.has(s.paramConfigId))
          .map(toGroupScoreInput);

        // Step: Detect repeat findings for this branch
        const repeatSummary = await detectRepeatFindingsForBranch(
          tenantId,
          assessment.branchId,
          undefined, // No current engagement filter — check all recent audits
        );

        // Step: Find the assessment to trend against
        const previous = await tx.ramAssessment.findFirst({
          where: {
            tenantId,
            branchId: assessment.branchId,
            status: "APPROVED",
            assessmentYear: { lt: assessment.assessmentYear },
          },
          orderBy: { assessmentYear: "desc" },
          include: { scores: SCORES_WITH_CONFIG },
        });

        const previousScores = previous && savedGroupScores(previous);

        const result = computeRamMatrix({
          scores: scoreInputs,
          repeatFindingCount: repeatSummary.hasRepeatFindings
            ? repeatSummary.repeatCount
            : 0,
          previous: previousScores && {
            assessmentYear: previous.assessmentYear,
            ...previousScores,
          },
        });

        // Update assessment only. Branch.ramScore / auditFrequency stay
        // on the last APPROVED assessment until CAE signs this one off.
        const updated = await tx.ramAssessment.update({
          where: { id: assessment.id },
          data: {
            compositeScore: result.compositeScore,
            rawCompositeScore: result.rawCompositeScore,
            riskCategory: result.rating,
            auditFrequency: result.auditFrequency,
            businessRiskScore: result.businessRiskScore,
            controlRiskScore: result.controlRiskScore,
            rawControlRiskScore: result.rawControlRiskScore,
            businessRiskLevel: result.businessRiskLevel,
            controlRiskLevel: result.controlRiskLevel,
            businessRiskTrend: result.businessRiskTrend,
            controlRiskTrend: result.controlRiskTrend,
            trendComparedToYear: result.trendComparedToYear,
            repeatUpliftApplied: result.repeatUpliftApplied,
            repeatFindingCount: result.repeatFindingCount,
            status: "COMPUTED",
            computedById: session.user.id,
            computedAt: new Date(),
          },
        });

        return updated;
      },
    );

    revalidatePath("/ram");
    return {
      success: true as const,
      data: {
        id: result.id,
        compositeScore: Number(result.compositeScore),
        riskCategory: result.riskCategory,
        auditFrequency: result.auditFrequency,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to compute RAM assessment.";
    logger.error(
      { error, action: "compute_ram_assessment", tenantId },
      message,
    );
    return { success: false as const, error: message };
  }
}
