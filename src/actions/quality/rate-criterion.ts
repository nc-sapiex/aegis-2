"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { lockQaAssessmentCycle } from "@/data-access/row-locks";
import { logger } from "@/lib/logger";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { isGap, validateRating } from "@/lib/qa-assessment-engine";
import { RateQaCriterionSchema, type RateQaCriterionInput } from "./schemas";

type Result =
  | { success: true; data: { id: string; gapIdentified: boolean } }
  | { success: false; error: string };

/** A refusal whose message is safe to show the user as-is. */
class QaRefusal extends Error {}

const FROZEN = "This cycle is completed; its ratings are frozen.";

/** Rate one criterion of an open cycle, with evidence and remarks. */
export async function rateQaCriterion(
  input: RateQaCriterionInput,
): Promise<Result> {
  const parsed = RateQaCriterionSchema.safeParse(input);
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

  const { assessmentId, rating } = parsed.data;
  const evidence = parsed.data.evidence || null;
  const remarks = parsed.data.remarks || null;
  const valid = validateRating({ rating, evidence, remarks });
  if (!valid.ok) return { success: false, error: valid.error };

  const gapIdentified = isGap(rating);
  let cycleId: string;
  try {
    cycleId = await withAuditedMutation(
      userActor(session),
      "quality.criterion_rated",
      async (tx) => {
        const row = await tx.qaSelfAssessment.findFirst({
          where: { id: assessmentId, tenantId },
          select: { id: true, cycleId: true },
        });
        if (!row || !row.cycleId) {
          throw new QaRefusal("Criterion not found.");
        }

        // Queue behind a completion of the same cycle, then check its status
        // under the lock: a rating never lands in a cycle that completed
        // while this request was in flight.
        if (!(await lockQaAssessmentCycle(tx, tenantId, row.cycleId))) {
          throw new QaRefusal("Criterion not found.");
        }
        const cycle = await tx.qaAssessmentCycle.findFirst({
          where: { id: row.cycleId, tenantId },
          select: { status: true },
        });
        if (!cycle) throw new QaRefusal("Criterion not found.");
        if (cycle.status !== "IN_PROGRESS") throw new QaRefusal(FROZEN);

        // Conditional on the cycle still being open, belt and braces with
        // the lock above.
        const { count } = await tx.qaSelfAssessment.updateMany({
          where: {
            id: assessmentId,
            tenantId,
            cycle: { tenantId, status: "IN_PROGRESS" },
          },
          data: {
            response: rating,
            evidence,
            remarks,
            gapIdentified,
            ratedById: session.user.id,
            ratedAt: new Date(),
          },
        });
        if (count !== 1) throw new QaRefusal(FROZEN);
        return row.cycleId;
      },
    );
  } catch (error) {
    if (error instanceof QaRefusal) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "rate_qa_criterion", tenantId },
      "Failed to rate QA criterion",
    );
    return {
      success: false,
      error: "Failed to save the rating. Please try again.",
    };
  }

  revalidatePath(`/quality/cycles/${cycleId}`);
  return { success: true, data: { id: assessmentId, gapIdentified } };
}
