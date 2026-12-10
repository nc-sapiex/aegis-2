"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { lockQaAssessmentCycle } from "@/data-access/row-locks";
import { logger } from "@/lib/logger";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  canCompleteCycle,
  isQaRating,
  summariseCycle,
} from "@/lib/qa-assessment-engine";
import { CompleteQaCycleSchema, type CompleteQaCycleInput } from "./schemas";

type Result =
  | { success: true; data: { overallRating: string | null } }
  | { success: false; error: string };

/** A refusal whose message is safe to show the user as-is. */
class QaRefusal extends Error {}

const ALREADY_DONE = "This cycle is already completed.";

/** Freeze a fully rated cycle and record its overall conformance. */
export async function completeQaCycle(
  input: CompleteQaCycleInput,
): Promise<Result> {
  const parsed = CompleteQaCycleSchema.safeParse(input);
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

  const { cycleId } = parsed.data;
  let overallRating: string | null;
  try {
    overallRating = await withAuditedMutation(
      userActor(session),
      "quality.cycle_completed",
      async (tx) => {
        // Lock the cycle so in-flight ratings finish (or wait) first, then
        // read the status and every criterion under the lock: the overall
        // rating is computed from exactly what the cycle holds at commit.
        if (!(await lockQaAssessmentCycle(tx, tenantId, cycleId))) {
          throw new QaRefusal("Cycle not found.");
        }
        const cycle = await tx.qaAssessmentCycle.findFirst({
          where: { id: cycleId, tenantId },
          select: {
            status: true,
            assessments: {
              where: { tenantId },
              select: { iiaStandard: true, response: true },
            },
          },
        });
        if (!cycle) throw new QaRefusal("Cycle not found.");
        if (cycle.status === "COMPLETED") throw new QaRefusal(ALREADY_DONE);

        const summary = summariseCycle(
          cycle.assessments.map((a) => ({
            groupCode: a.iiaStandard,
            rating: isQaRating(a.response) ? a.response : null,
          })),
        );
        const ready = canCompleteCycle(summary);
        if (!ready.ok) throw new QaRefusal(ready.error);

        const { count } = await tx.qaAssessmentCycle.updateMany({
          where: { id: cycleId, tenantId, status: "IN_PROGRESS" },
          data: {
            status: "COMPLETED",
            overallRating: summary.overall,
            summary: parsed.data.summary || null,
            completedById: session.user.id,
            completedAt: new Date(),
          },
        });
        if (count !== 1) throw new QaRefusal(ALREADY_DONE);
        return summary.overall;
      },
    );
  } catch (error) {
    if (error instanceof QaRefusal) {
      return { success: false, error: error.message };
    }
    logger.error(
      { error, action: "complete_qa_cycle", tenantId },
      "Failed to complete QA cycle",
    );
    return {
      success: false,
      error: "Failed to complete the cycle. Please try again.",
    };
  }

  revalidatePath("/quality");
  revalidatePath(`/quality/cycles/${cycleId}`);
  return { success: true, data: { overallRating } };
}
