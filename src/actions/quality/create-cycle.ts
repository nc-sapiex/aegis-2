"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { QA_FRAMEWORK, flattenFramework } from "@/lib/qa-framework";
import { CreateQaCycleSchema, type CreateQaCycleInput } from "./schemas";

type Result =
  { success: true; data: { id: string } } | { success: false; error: string };

const KIND_TITLE = {
  INTERNAL_ANNUAL: "Annual internal self-assessment",
  EXTERNAL_PERIODIC: "External quality review",
} as const;

function fyLabel(year: number): string {
  return `FY ${year}-${String(year + 1).slice(2)}`;
}

/**
 * Open a QA cycle and snapshot every framework criterion into it as an
 * unrated QaSelfAssessment row. One cycle per kind per fiscal year.
 */
export async function createQaCycle(
  input: CreateQaCycleInput,
): Promise<Result> {
  const parsed = CreateQaCycleSchema.safeParse(input);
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

  const { kind, fiscalYear } = parsed.data;
  const externalAssessor = parsed.data.externalAssessor || null;
  if (kind === "EXTERNAL_PERIODIC" && !externalAssessor) {
    return {
      success: false,
      error: "Name the external assessor for an external review.",
    };
  }

  const existing = await prismaForTenant(tenantId).qaAssessmentCycle.findFirst({
    where: { tenantId, kind, fiscalYear },
    select: { id: true },
  });
  if (existing) {
    return {
      success: false,
      error: `A ${KIND_TITLE[kind].toLowerCase()} for ${fyLabel(fiscalYear)} already exists.`,
    };
  }

  const criteria = flattenFramework();
  let cycle: { id: string };
  try {
    cycle = await withAuditedMutation(
      userActor(session),
      "quality.cycle_created",
      async (tx) => {
        const created = await tx.qaAssessmentCycle.create({
          data: {
            tenantId,
            kind,
            fiscalYear,
            title: `${KIND_TITLE[kind]} ${fyLabel(fiscalYear)}`,
            frameworkVersion: QA_FRAMEWORK.version,
            externalAssessor,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        await tx.qaSelfAssessment.createMany({
          data: criteria.map((c) => ({
            tenantId,
            cycleId: created.id,
            assessmentYear: fiscalYear,
            iiaStandard: c.groupCode,
            criterionCode: c.code,
            question: c.text,
          })),
        });
        return created;
      },
    );
  } catch (error) {
    console.error("createQaCycle failed", error);
    return { success: false, error: "The cycle could not be created." };
  }

  revalidatePath("/quality");
  return { success: true, data: { id: cycle.id } };
}
