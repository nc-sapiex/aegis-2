"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { getBranchesForAnnualPlan } from "@/data-access/audit-plans";
import { lockAnnualAuditPlan } from "@/data-access/row-locks";
import { fiscalYearLabel, type Quarter } from "@/lib/fiscal-year";
import { GENERATOR_SOURCE } from "@/lib/annual-plan-snapshot";
import { GenerateAnnualPlanSchema } from "./schemas";
import type { GenerateAnnualPlanInput } from "./schemas";

const QUARTERS: Quarter[] = [
  "Q1_APR_JUN",
  "Q2_JUL_SEP",
  "Q3_OCT_DEC",
  "Q4_JAN_MAR",
];

/** A refusal whose message is safe to show the user as-is. */
class PlanRefusal extends Error {}

const PLAN_CHANGED =
  "The plan changed while you were working on it. Reload the page.";

/** Prisma's unique-constraint violation. */
function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

/**
 * Generate the annual audit plan from RAM scores and audit frequency.
 *
 * Two modes:
 * 1. Preview (autoCreateEngagements=false): returns the computed schedule.
 * 2. Commit (autoCreateEngagements=true), in one audited transaction:
 *    - creates the year's DRAFT AnnualAuditPlan (v1), or locks the current
 *      version FOR UPDATE and reuses it when it is still DRAFT under the
 *      lock; refuses when it is submitted or approved ("Revise the plan
 *      first");
 *    - makes sure the year has all four quarter AuditPlan rows, linked to
 *      that version;
 *    - deletes the engagements an earlier commit generated that are still
 *      PLANNED, so a repeat commit replaces rather than duplicates;
 *    - files one engagement per branch in the quarter row its planned start
 *      falls in, skipping branches whose generated engagement has already
 *      moved past PLANNED (after a revise).
 *
 * Generated engagements carry `metadata.source = "annual_plan_generator"`:
 * engagements created by hand or as surprise audits on the same quarter
 * rows are never deleted by a regenerate.
 *
 * Security: audit_plan:create; tenantId from the session.
 */
export async function generateAnnualPlan(input: GenerateAnnualPlanInput) {
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:create")) {
    return {
      success: false as const,
      error: "You do not have permission to create audit plans.",
    };
  }

  const parsed = GenerateAnnualPlanSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0].message,
    };
  }
  const validated = parsed.data;

  // "2025-26" → 2025
  const fyYear = parseInt(validated.fiscalYear.split("-")[0], 10);
  const fyLabel = fiscalYearLabel(fyYear);

  try {
    const schedules = await getBranchesForAnnualPlan(
      session,
      validated.fiscalYear,
    );

    if (schedules.length === 0) {
      return {
        success: false as const,
        error: "No branches found to schedule for audit plan.",
      };
    }

    if (!validated.autoCreateEngagements) {
      return {
        success: true as const,
        data: { preview: schedules },
      };
    }

    const result = await withAuditedMutation(
      userActor(session),
      "audit_plan.generated",
      async (tx) => {
        // 1. The year's current version: create v1, reuse a DRAFT, or refuse.
        //    An existing version is locked FOR UPDATE and read again under
        //    the lock, so a regenerate and a submit (or revise) of the same
        //    version run one after the other, never interleaved. Two first
        //    commits for a year race on the (tenantId, fiscalYear, version)
        //    unique constraint instead; the loser is rolled back and told
        //    the plan changed (see the catch below).
        const latestVersion = () =>
          tx.annualAuditPlan.findFirst({
            where: { tenantId, fiscalYear: fyYear },
            orderBy: { version: "desc" },
            select: { id: true, version: true, status: true },
          });

        const found = await latestVersion();
        let current = found;
        if (found) {
          await lockAnnualAuditPlan(tx, tenantId, found.id);
          current = await latestVersion();
          // A revise committed while we waited: the locked row is now
          // SUPERSEDED and a newer version is the current one.
          if (!current || current.id !== found.id) {
            throw new PlanRefusal(PLAN_CHANGED);
          }
        }

        if (current && current.status === "SUBMITTED") {
          throw new PlanRefusal(
            `The FY ${fyLabel} plan (v${current.version}) is submitted for approval. It can be regenerated after it is returned.`,
          );
        }
        if (current && current.status !== "DRAFT") {
          throw new PlanRefusal(
            `The FY ${fyLabel} plan (v${current.version}) is approved. Revise the plan first.`,
          );
        }

        const annualPlan =
          current ??
          (await tx.annualAuditPlan.create({
            data: {
              tenantId,
              fiscalYear: fyYear,
              version: 1,
              status: "DRAFT",
              createdById: session.user.id,
            },
            select: { id: true, version: true, status: true },
          }));

        // 2. Four quarter rows, all pointing at this version.
        const quarterRowIds = {} as Record<Quarter, string>;
        for (const quarter of QUARTERS) {
          const existing = await tx.auditPlan.findFirst({
            where: { tenantId, year: fyYear, quarter },
            select: { id: true, annualPlanId: true },
          });
          if (existing) {
            if (existing.annualPlanId !== annualPlan.id) {
              await tx.auditPlan.update({
                where: { id: existing.id },
                data: { annualPlanId: annualPlan.id },
              });
            }
            quarterRowIds[quarter] = existing.id;
          } else {
            const created = await tx.auditPlan.create({
              data: {
                tenantId,
                year: fyYear,
                quarter,
                status: "PLANNED",
                annualPlanId: annualPlan.id,
              },
              select: { id: true },
            });
            quarterRowIds[quarter] = created.id;
          }
        }
        const rowIds = Object.values(quarterRowIds);
        const generated = {
          tenantId,
          auditPlanId: { in: rowIds },
          metadata: { path: ["source"], equals: GENERATOR_SOURCE },
        };

        // 3. Replace, don't duplicate: drop this draft's generated engagements
        //    that have not started.
        const removed = await tx.auditEngagement.deleteMany({
          where: { ...generated, tenantId, status: "PLANNED" },
        });

        // 4. Branches whose generated engagement already moved on keep it.
        const started = await tx.auditEngagement.findMany({
          where: { ...generated, tenantId, status: { not: "CANCELLED" } },
          select: { branchId: true },
        });
        const startedBranches = new Set(started.map((e) => e.branchId));
        const toCreate = schedules.filter(
          (s) => !startedBranches.has(s.branchId),
        );

        const created = await tx.auditEngagement.createMany({
          data: toCreate.map((schedule) => ({
            tenantId,
            auditPlanId: quarterRowIds[schedule.quarterAssigned],
            branchId: schedule.branchId,
            scheduledStartDate: schedule.nextAuditDate,
            status: "PLANNED" as const,
            auditType: "RBIA",
            metadata: { source: GENERATOR_SOURCE },
          })),
        });

        return {
          planId: annualPlan.id,
          version: annualPlan.version,
          engagementsCount: created.count,
          replacedCount: removed.count,
          skippedCount: schedules.length - toCreate.length,
        };
      },
    );

    revalidatePath("/audit-plans");

    return {
      success: true as const,
      data: result,
    };
  } catch (error) {
    if (error instanceof PlanRefusal) {
      return { success: false as const, error: error.message };
    }
    // Two first commits for the same year: the (tenantId, fiscalYear,
    // version) unique constraint let one create v1 and rolled this one back.
    if (isUniqueViolation(error)) {
      return { success: false as const, error: PLAN_CHANGED };
    }
    logger.error(
      {
        error,
        action: "generate_annual_plan",
        tenantId,
        fiscalYear: validated.fiscalYear,
      },
      "Failed to generate annual audit plan",
    );

    return {
      success: false as const,
      error: "Failed to generate annual audit plan. Please try again.",
    };
  }
}
