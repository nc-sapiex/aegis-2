"use server";

import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { hasPermission, type Role } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { computeNextAuditDate } from "@/data-access/audit-plans";
import type { BranchAuditSchedule } from "@/data-access/audit-plans";
import {
  branchRiskRating,
  ratingFrequency,
  RISK_RATINGS,
  type RiskRating,
} from "@/lib/ram-risk-matrix";
import { z } from "zod";

/**
 * Input schema for what-if simulation.
 *
 * Users can override the risk rating of specific branches to see
 * how the annual audit plan changes. No DB writes.
 */
const SimulatePlanSchema = z.object({
  fiscalYear: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Invalid fiscal year format (e.g., 2025-26)"),
  overrides: z
    .array(
      z.object({
        branchId: z.string().uuid("Invalid branch ID"),
        rating: z.enum(RISK_RATINGS, "Choose a risk rating"),
      }),
    )
    .min(1, "At least one override is required")
    .max(100),
});

export type SimulatePlanInput = z.infer<typeof SimulatePlanSchema>;

export type SimulationResult = {
  branchId: string;
  branchCode: string;
  branchName: string;
  originalRating: RiskRating;
  simulatedRating: RiskRating;
  originalFrequency: number;
  simulatedFrequency: number;
  originalNextAudit: Date;
  simulatedNextAudit: Date;
  changed: boolean;
};

/**
 * What-if simulation for audit planning (R53).
 *
 * Allows users to adjust risk ratings hypothetically and see how the audit
 * plan changes — frequencies and next audit dates — without
 * writing anything to the database.
 *
 * Security: Requires audit_plan:create permission, tenant-scoped queries.
 *
 * @param input - Fiscal year + array of { branchId, rating } overrides
 * @returns Simulation results showing original vs simulated values per branch
 */
export async function simulatePlan(input: SimulatePlanInput): Promise<{
  success: boolean;
  data?: {
    results: SimulationResult[];
    summary: {
      totalBranches: number;
      branchesAffected: number;
      highRiskOriginal: number;
      highRiskSimulated: number;
      mediumRiskOriginal: number;
      mediumRiskSimulated: number;
      lowRiskOriginal: number;
      lowRiskSimulated: number;
    };
  };
  error?: string;
}> {
  // ─── Authentication & Authorization ──────────────────────────
  const session = await getRequiredSession();
  const userRoles = session.user.roles;
  const tenantId = session.user.tenantId;

  if (!hasPermission(userRoles, "audit_plan:create")) {
    return {
      success: false,
      error: "You do not have permission to simulate audit plans.",
    };
  }

  // ─── Input Validation ────────────────────────────────────────
  const parsed = SimulatePlanSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const validated = parsed.data;

  try {
    const db = prismaForTenant(tenantId);

    // Build overrides map for O(1) lookup
    const overrideMap = new Map(
      validated.overrides.map((o) => [o.branchId, o.rating]),
    );

    // Fetch branches involved in overrides
    const branches = await db.branch.findMany({
      where: {
        tenantId,
        id: { in: validated.overrides.map((o) => o.branchId) },
      },
      select: {
        id: true,
        code: true,
        name: true,
        ramScore: true,
        ramRating: true,
        lastAuditDate: true,
        auditFrequency: true,
      },
    });

    if (branches.length === 0) {
      return { success: false, error: "No matching branches found." };
    }

    // Compute simulation results
    const results: SimulationResult[] = branches.map((branch) => {
      const originalRating = branchRiskRating({
        ramRating: branch.ramRating,
        ramScore: branch.ramScore === null ? null : Number(branch.ramScore),
      });
      const simulatedRating = overrideMap.get(branch.id)!;

      const originalFreq = ratingFrequency(originalRating);
      const simulatedFreq = ratingFrequency(simulatedRating);

      const originalNext = computeNextAuditDate(
        branch.lastAuditDate,
        originalFreq,
      );
      const simulatedNext = computeNextAuditDate(
        branch.lastAuditDate,
        simulatedFreq,
      );

      return {
        branchId: branch.id,
        branchCode: branch.code,
        branchName: branch.name,
        originalRating,
        simulatedRating,
        originalFrequency: originalFreq,
        simulatedFrequency: simulatedFreq,
        originalNextAudit: originalNext,
        simulatedNextAudit: simulatedNext,
        changed: originalRating !== simulatedRating,
      };
    });

    // Summary statistics
    const highOrAbove = (r: RiskRating) => r !== "LOW" && r !== "MEDIUM";
    const summary = {
      totalBranches: results.length,
      branchesAffected: results.filter((r) => r.changed).length,
      highRiskOriginal: results.filter((r) => highOrAbove(r.originalRating))
        .length,
      highRiskSimulated: results.filter((r) => highOrAbove(r.simulatedRating))
        .length,
      mediumRiskOriginal: results.filter((r) => r.originalRating === "MEDIUM")
        .length,
      mediumRiskSimulated: results.filter((r) => r.simulatedRating === "MEDIUM")
        .length,
      lowRiskOriginal: results.filter((r) => r.originalRating === "LOW").length,
      lowRiskSimulated: results.filter((r) => r.simulatedRating === "LOW")
        .length,
    };

    return { success: true, data: { results, summary } };
  } catch (error) {
    logger.error(
      { error, action: "simulate_plan", tenantId },
      "What-if simulation failed",
    );
    return { success: false, error: "Simulation failed. Please try again." };
  }
}
