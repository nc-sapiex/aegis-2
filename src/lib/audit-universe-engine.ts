/**
 * Unified audit universe periodicity (SDD M14, pp. 58–59).
 *
 * Pure: takes values, returns values. No Prisma, no clock — callers pass
 * `asOf`.
 *
 * Each auditable entity carries one coverage row per audit type it is subject
 * to. The RBI-required periodicity comes from the audit type:
 *
 * - RBIA: risk-based, 12 / 18 / 24 months from the entity's composite risk
 *   (the same thresholds as the RAM engine).
 * - Branch internal inspection: at least once in 12 months, surprise
 *   character mandatory.
 * - Concurrent audit: continuous, reported monthly → 1 month.
 * - IS / EDP audit: annual → 12 months.
 * - Statutory audit follow-up: annual → 12 months.
 *
 * A bank may plan a different periodicity (frequencyOverride). The overdue
 * view measures against the RBI requirement, and separately flags a plan
 * whose periodicity is longer than RBI allows.
 */

import { derivePlanInput } from "./risk-register-engine";

export const AUDIT_TYPES = [
  "RBIA",
  "INTERNAL_INSPECTION",
  "CONCURRENT",
  "IS_AUDIT",
  "STATUTORY",
] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

export const AUDIT_TYPE_LABEL: Record<AuditType, string> = {
  RBIA: "RBIA",
  INTERNAL_INSPECTION: "Internal inspection",
  CONCURRENT: "Concurrent",
  IS_AUDIT: "IS / EDP",
  STATUTORY: "Statutory",
};

export const ENTITY_TYPES = [
  "BRANCH",
  "HO_DEPARTMENT",
  "PROCESS",
  "PRODUCT",
  "CHANNEL",
  "IT_SYSTEM",
  "VENDOR",
  "ZONE",
  "PROJECT",
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ENTITY_TYPE_LABEL: Record<EntityType, string> = {
  BRANCH: "Branch",
  HO_DEPARTMENT: "HO department",
  PROCESS: "Process",
  PRODUCT: "Product",
  CHANNEL: "Channel",
  IT_SYSTEM: "IT system",
  VENDOR: "Vendor",
  ZONE: "Zone",
  PROJECT: "Project",
};

export const ENTITY_STATUSES = ["ACTIVE", "INACTIVE", "MERGED"] as const;
export type EntityStatus = (typeof ENTITY_STATUSES)[number];

interface FixedRule {
  months: number;
  surprise: boolean;
  basis: string;
}

const FIXED_RULES: Record<Exclude<AuditType, "RBIA">, FixedRule> = {
  INTERNAL_INSPECTION: {
    months: 12,
    surprise: true,
    basis: "At least once in 12 months; surprise character mandatory",
  },
  CONCURRENT: {
    months: 1,
    surprise: false,
    basis: "Continuous; reported monthly",
  },
  IS_AUDIT: { months: 12, surprise: false, basis: "Annual IS / EDP audit" },
  STATUTORY: {
    months: 12,
    surprise: false,
    basis: "Annual statutory audit follow-up",
  },
};

/** Audit types a new entity of each kind starts with. */
export function defaultAuditTypes(entityType: EntityType): AuditType[] {
  switch (entityType) {
    case "BRANCH":
      return ["RBIA", "INTERNAL_INSPECTION"];
    case "IT_SYSTEM":
    case "CHANNEL":
    case "VENDOR":
      return ["IS_AUDIT"];
    default:
      return ["RBIA"];
  }
}

export function defaultSurpriseRequired(auditType: AuditType): boolean {
  return auditType === "RBIA" ? false : FIXED_RULES[auditType].surprise;
}

/** RBI-required months between audits of this type for this entity. */
export function requiredFrequencyMonths(
  auditType: AuditType,
  compositeScore: number | null,
): number {
  if (auditType === "RBIA") {
    return derivePlanInput(compositeScore).frequencyMonths;
  }
  return FIXED_RULES[auditType].months;
}

export function periodicityBasis(auditType: AuditType): string {
  return auditType === "RBIA"
    ? "Risk-based: 12 / 18 / 24 months by risk rating"
    : FIXED_RULES[auditType].basis;
}

/** Add calendar months in UTC, clamping to the last day of the target month. */
export function addMonthsUtc(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      Math.min(date.getUTCDate(), lastDay),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}

const DAY_MS = 86_400_000;

function wholeDaysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

export type CoverageStatus =
  "NEVER_AUDITED" | "OVERDUE" | "DUE_SOON" | "ON_TRACK";

export interface CoverageInput {
  auditType: AuditType;
  lastAuditDate: Date | null;
  frequencyOverride: number | null;
}

export interface CoverageResult {
  auditType: AuditType;
  requiredMonths: number;
  plannedMonths: number;
  /** Planned periodicity is longer than RBI allows. */
  planExceedsRbi: boolean;
  rbiDueDate: Date | null;
  plannedDueDate: Date | null;
  status: CoverageStatus;
  /** Positive when past the RBI due date, negative while still inside it. */
  daysPastRbiDue: number | null;
}

/** Days before the RBI due date that count as "due soon". */
export function dueSoonWindowDays(requiredMonths: number): number {
  return requiredMonths <= 1 ? 7 : 30;
}

export function evaluateCoverage(
  input: CoverageInput,
  compositeScore: number | null,
  asOf: Date,
): CoverageResult {
  const requiredMonths = requiredFrequencyMonths(
    input.auditType,
    compositeScore,
  );
  const plannedMonths = input.frequencyOverride ?? requiredMonths;
  const base = {
    auditType: input.auditType,
    requiredMonths,
    plannedMonths,
    planExceedsRbi: plannedMonths > requiredMonths,
  };

  if (!input.lastAuditDate) {
    return {
      ...base,
      rbiDueDate: null,
      plannedDueDate: null,
      status: "NEVER_AUDITED",
      daysPastRbiDue: null,
    };
  }

  const rbiDueDate = addMonthsUtc(input.lastAuditDate, requiredMonths);
  const plannedDueDate = addMonthsUtc(input.lastAuditDate, plannedMonths);
  const daysPastRbiDue = wholeDaysBetween(rbiDueDate, asOf);

  let status: CoverageStatus = "ON_TRACK";
  if (daysPastRbiDue > 0) status = "OVERDUE";
  else if (-daysPastRbiDue <= dueSoonWindowDays(requiredMonths))
    status = "DUE_SOON";

  return { ...base, rbiDueDate, plannedDueDate, status, daysPastRbiDue };
}

export interface OverdueRow<T> {
  item: T;
  coverage: CoverageResult;
}

/**
 * Coverage rows that break RBI periodicity, worst first: overdue by most
 * days, then never-audited, then plans longer than RBI allows.
 */
export function overdueAgainstRbi<T>(rows: OverdueRow<T>[]): OverdueRow<T>[] {
  const rank = (c: CoverageResult) =>
    c.status === "OVERDUE" ? 0 : c.status === "NEVER_AUDITED" ? 1 : 2;
  return rows
    .filter(
      (r) =>
        r.coverage.status === "OVERDUE" ||
        r.coverage.status === "NEVER_AUDITED" ||
        r.coverage.planExceedsRbi,
    )
    .sort((a, b) => {
      const d = rank(a.coverage) - rank(b.coverage);
      if (d !== 0) return d;
      return (
        (b.coverage.daysPastRbiDue ?? 0) - (a.coverage.daysPastRbiDue ?? 0)
      );
    });
}

/**
 * Group RBI due dates into calendar months (UTC, "YYYY-MM") from `asOf` for
 * `months` months, for the universe calendar. Overdue items fall in the
 * current month.
 */
export function dueCalendar<T>(
  rows: OverdueRow<T>[],
  asOf: Date,
  months = 12,
): { month: string; items: OverdueRow<T>[] }[] {
  const start = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1),
  );
  const buckets = Array.from({ length: months }, (_, i) => {
    const d = addMonthsUtc(start, i);
    return {
      month: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      items: [] as OverdueRow<T>[],
    };
  });
  const end = addMonthsUtc(start, months);
  for (const r of rows) {
    const due = r.coverage.rbiDueDate;
    if (!due || due >= end) continue;
    const idx =
      due < start
        ? 0
        : (due.getUTCFullYear() - start.getUTCFullYear()) * 12 +
          (due.getUTCMonth() - start.getUTCMonth());
    buckets[idx].items.push(r);
  }
  for (const b of buckets) {
    b.items.sort(
      (x, y) =>
        (x.coverage.rbiDueDate as Date).getTime() -
        (y.coverage.rbiDueDate as Date).getTime(),
    );
  }
  return buckets;
}
