import "server-only";
import { addMonths, isAfter } from "date-fns";
import { prismaForTenant } from "./prisma";
import type { AuthSession as Session } from "@/lib/auth";
import type { Quarter } from "@/generated/prisma/enums";
import {
  branchRiskRating,
  planningRank,
  type RiskRating,
} from "@/lib/ram-risk-matrix";

/**
 * Branch audit schedule for annual plan generation.
 */
export type BranchAuditSchedule = {
  branchId: string;
  branchCode: string;
  branchName: string;
  ramScore: number | null;
  lastAuditDate: Date | null;
  nextAuditDate: Date;
  /** The branch's risk matrix rating. */
  priority: RiskRating;
  quarterAssigned: Quarter;
  auditFrequency: number | null;
};

/**
 * Compute next audit date based on last audit date and frequency.
 *
 * Logic:
 * - If lastAuditDate is null: audit ASAP (current date + 30 days)
 * - If auditFrequency is null: default to 12 months
 * - Otherwise: lastAuditDate + auditFrequency months
 *
 * @param lastAuditDate - Last audit completion date (nullable)
 * @param auditFrequency - Audit frequency in months (nullable)
 * @returns Next scheduled audit date
 */
export function computeNextAuditDate(
  lastAuditDate: Date | null,
  auditFrequency: number | null,
): Date {
  const now = new Date();

  // If never audited, schedule for ASAP (30 days out)
  if (!lastAuditDate) {
    return addMonths(now, 1);
  }

  // Default frequency to 12 months if not set
  const frequency = auditFrequency ?? 12;

  // Compute next audit date
  const nextDate = addMonths(lastAuditDate, frequency);

  // If already overdue, return current date (audit immediately)
  if (isAfter(now, nextDate)) {
    return now;
  }

  return nextDate;
}

/**
 * Get quarter for a given date (Indian FY quarters).
 *
 * Q1 = Apr-Jun, Q2 = Jul-Sep, Q3 = Oct-Dec, Q4 = Jan-Mar
 *
 * @param date - Date to determine quarter
 * @returns Quarter enum value
 */
function getQuarterForDate(date: Date): Quarter {
  const month = date.getMonth(); // 0-indexed: 0=Jan, 3=Apr

  if (month >= 3 && month <= 5) return "Q1_APR_JUN";
  if (month >= 6 && month <= 8) return "Q2_JUL_SEP";
  if (month >= 9 && month <= 11) return "Q3_OCT_DEC";
  return "Q4_JAN_MAR"; // Jan-Mar
}

/**
 * Get all branches with computed audit schedules for annual plan generation.
 *
 * Fetches all branches, computes next audit date based on RAM-derived frequency
 * and last audit date, assigns the risk rating and quarter.
 *
 * Security: Uses session for tenant isolation via prismaForTenant.
 *
 * @param session - User session with tenantId
 * @param fiscalYear - Fiscal year label (e.g., "2025-26") — currently unused, reserved for future filtering
 * @returns Schedules with the highest risk first, then the earliest next audit
 */
export async function getBranchesForAnnualPlan(
  session: Session,
  fiscalYear: string,
): Promise<BranchAuditSchedule[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);

  // Fetch all branches with RAM data
  const branches = await db.branch.findMany({
    where: { tenantId },
    select: {
      id: true,
      code: true,
      name: true,
      ramScore: true,
      ramRating: true,
      ramRiskIncreasing: true,
      lastAuditDate: true,
      auditFrequency: true,
    },
    orderBy: { code: "asc" },
  });

  // Compute schedule for each branch
  const ranked = branches.map((branch) => {
    const ramScore = branch.ramScore ? Number(branch.ramScore) : null;
    const nextAuditDate = computeNextAuditDate(
      branch.lastAuditDate,
      branch.auditFrequency,
    );
    const priority = branchRiskRating({
      ramRating: branch.ramRating,
      ramScore,
    });
    const quarterAssigned = getQuarterForDate(nextAuditDate);

    const schedule: BranchAuditSchedule = {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      ramScore,
      lastAuditDate: branch.lastAuditDate,
      nextAuditDate,
      priority,
      quarterAssigned,
      auditFrequency: branch.auditFrequency,
    };
    return { schedule, rank: planningRank(priority, branch.ramRiskIncreasing) };
  });

  // Highest risk first, then the earliest next audit.
  ranked.sort(
    (a, b) =>
      b.rank - a.rank ||
      a.schedule.nextAuditDate.getTime() - b.schedule.nextAuditDate.getTime(),
  );

  return ranked.map((r) => r.schedule);
}
