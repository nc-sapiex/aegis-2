"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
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
  const cycle = await prismaForTenant(tenantId).qaAssessmentCycle.findFirst({
    where: { id: cycleId, tenantId },
    select: {
      status: true,
      assessments: {
        where: { tenantId },
        select: { iiaStandard: true, response: true },
      },
    },
  });
  if (!cycle) return { success: false, error: "Cycle not found." };
  if (cycle.status === "COMPLETED") {
    return { success: false, error: "This cycle is already completed." };
  }

  const summary = summariseCycle(
    cycle.assessments.map((a) => ({
      groupCode: a.iiaStandard,
      rating: isQaRating(a.response) ? a.response : null,
    })),
  );
  const ready = canCompleteCycle(summary);
  if (!ready.ok) return { success: false, error: ready.error };

  await withAuditedMutation(
    userActor(session),
    "quality.cycle_completed",
    async (tx) => {
      await tx.qaAssessmentCycle.update({
        where: { id: cycleId, tenantId },
        data: {
          status: "COMPLETED",
          overallRating: summary.overall,
          summary: parsed.data.summary || null,
          completedById: session.user.id,
          completedAt: new Date(),
        },
      });
    },
  );

  revalidatePath("/quality");
  revalidatePath(`/quality/cycles/${cycleId}`);
  return { success: true, data: { overallRating: summary.overall } };
}
