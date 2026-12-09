"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { isGap, validateRating } from "@/lib/qa-assessment-engine";
import { RateQaCriterionSchema, type RateQaCriterionInput } from "./schemas";

type Result =
  | { success: true; data: { id: string; gapIdentified: boolean } }
  | { success: false; error: string };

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

  const row = await prismaForTenant(tenantId).qaSelfAssessment.findFirst({
    where: { id: assessmentId, tenantId },
    select: { id: true, cycleId: true, cycle: { select: { status: true } } },
  });
  if (!row || !row.cycleId || !row.cycle) {
    return { success: false, error: "Criterion not found." };
  }
  if (row.cycle.status !== "IN_PROGRESS") {
    return {
      success: false,
      error: "This cycle is completed; its ratings are frozen.",
    };
  }

  const gapIdentified = isGap(rating);
  await withAuditedMutation(
    userActor(session),
    "quality.criterion_rated",
    async (tx) => {
      await tx.qaSelfAssessment.update({
        where: { id: assessmentId, tenantId },
        data: {
          response: rating,
          evidence,
          remarks,
          gapIdentified,
          ratedById: session.user.id,
          ratedAt: new Date(),
        },
      });
    },
  );

  revalidatePath(`/quality/cycles/${row.cycleId}`);
  return { success: true, data: { id: assessmentId, gapIdentified } };
}
