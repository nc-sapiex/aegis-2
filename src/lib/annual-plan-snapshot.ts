/**
 * Annual plan snapshot — pure.
 *
 * On submit the server freezes the plan's engagement schedule into
 * `AnnualAuditPlan.snapshot`. The snapshot is what the CAE approves, what
 * "Export for Board" prints for any version, and what stays readable after a
 * version is superseded and its quarter rows point elsewhere.
 *
 * One builder shared by the submit action, the export route (for a draft
 * that has no snapshot yet) and the seeds, so all three count the same set:
 * surprise audits and cancelled engagements are not part of the annual plan.
 *
 * No Prisma, no clock: the caller passes `takenAt`.
 */

import type { Quarter } from "./fiscal-year";
import { branchRiskRating, type RiskRating } from "./ram-risk-matrix";

export const SNAPSHOT_SCHEMA_VERSION = 1;

/** Marks engagements the annual plan generator created, in `metadata.source`. */
export const GENERATOR_SOURCE = "annual_plan_generator";

export type AnnualPlanSnapshotRow = {
  engagementId: string;
  branchCode: string | null;
  branchName: string | null;
  quarter: Quarter;
  /** ISO date (yyyy-mm-dd) of the planned start, or null. */
  plannedStart: string | null;
  /** ISO date (yyyy-mm-dd) of the planned completion, or null. */
  plannedEnd: string | null;
  ramScore: number | null;
  /** Risk matrix rating; absent from snapshots taken before the matrix. */
  ramRating?: RiskRating;
  /** Audit frequency in months. */
  auditFrequency: number | null;
};

export type AnnualPlanSnapshot = {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  fiscalYear: number;
  version: number;
  takenAt: string;
  rows: AnnualPlanSnapshotRow[];
};

/** The engagement shape the builder reads, as the DAL selects it. */
export type SnapshotEngagement = {
  id: string;
  status: string;
  auditType: string | null;
  scheduledStartDate: Date | null;
  completionDate: Date | null;
  auditPlan: { quarter: Quarter };
  branch: {
    code: string;
    name: string;
    ramScore: number | string | { toString(): string } | null;
    ramRating: string | null;
    auditFrequency: number | null;
  } | null;
};

const QUARTER_ORDER: Record<Quarter, number> = {
  Q1_APR_JUN: 1,
  Q2_JUL_SEP: 2,
  Q3_OCT_DEC: 3,
  Q4_JAN_MAR: 4,
};

/** Whether an engagement belongs to the annual plan's schedule. */
export function countsTowardPlan(engagement: {
  auditType: string | null;
  status: string;
}): boolean {
  return (
    engagement.auditType !== "SURPRISE" && engagement.status !== "CANCELLED"
  );
}

function isoDate(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function toNumber(
  value: number | string | { toString(): string } | null,
): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

/** Rows of the schedule, in quarter, then start date, then branch order. */
export function buildSnapshotRows(
  engagements: SnapshotEngagement[],
): AnnualPlanSnapshotRow[] {
  return engagements
    .filter(countsTowardPlan)
    .map((e) => ({
      engagementId: e.id,
      branchCode: e.branch?.code ?? null,
      branchName: e.branch?.name ?? null,
      quarter: e.auditPlan.quarter,
      plannedStart: isoDate(e.scheduledStartDate),
      plannedEnd: isoDate(e.completionDate),
      ramScore: toNumber(e.branch?.ramScore ?? null),
      ...(e.branch && {
        ramRating: branchRiskRating({
          ramRating: e.branch.ramRating,
          ramScore: toNumber(e.branch.ramScore),
        }),
      }),
      auditFrequency: e.branch?.auditFrequency ?? null,
    }))
    .sort(
      (a, b) =>
        QUARTER_ORDER[a.quarter] - QUARTER_ORDER[b.quarter] ||
        (a.plannedStart ?? "9999").localeCompare(b.plannedStart ?? "9999") ||
        (a.branchCode ?? "").localeCompare(b.branchCode ?? ""),
    );
}

export function buildAnnualPlanSnapshot(input: {
  fiscalYear: number;
  version: number;
  takenAt: Date;
  engagements: SnapshotEngagement[];
}): AnnualPlanSnapshot {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    fiscalYear: input.fiscalYear,
    version: input.version,
    takenAt: input.takenAt.toISOString(),
    rows: buildSnapshotRows(input.engagements),
  };
}

const QUARTERS = new Set(Object.keys(QUARTER_ORDER));

/**
 * Read a stored snapshot back. Returns null for anything that is not a
 * snapshot this module wrote, rather than trusting the JSON column's shape.
 */
export function parseAnnualPlanSnapshot(
  value: unknown,
): AnnualPlanSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) return null;
  if (typeof v.fiscalYear !== "number" || typeof v.version !== "number") {
    return null;
  }
  if (typeof v.takenAt !== "string" || !Array.isArray(v.rows)) return null;
  const rows = v.rows.filter(
    (r): r is AnnualPlanSnapshotRow =>
      !!r &&
      typeof r === "object" &&
      typeof (r as AnnualPlanSnapshotRow).engagementId === "string" &&
      QUARTERS.has((r as AnnualPlanSnapshotRow).quarter),
  );
  if (rows.length !== v.rows.length) return null;
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    fiscalYear: v.fiscalYear,
    version: v.version,
    takenAt: v.takenAt,
    rows,
  };
}
