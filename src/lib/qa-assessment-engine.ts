/**
 * QA self-assessment arithmetic (SDD M13): rating validation, cycle summary,
 * overall conformance, gap list and improvement-action state.
 *
 * Pure: takes values, returns values. No Prisma, no clock — callers pass
 * `asOf` where a date matters.
 */

export const QA_RATINGS = [
  "CONFORMS",
  "PARTIALLY_CONFORMS",
  "DOES_NOT_CONFORM",
  "NOT_APPLICABLE",
] as const;

export type QaRating = (typeof QA_RATINGS)[number];

export const QA_RATING_LABELS: Record<QaRating, string> = {
  CONFORMS: "Generally conforms",
  PARTIALLY_CONFORMS: "Partially conforms",
  DOES_NOT_CONFORM: "Does not conform",
  NOT_APPLICABLE: "Not applicable",
};

export function isQaRating(value: unknown): value is QaRating {
  return (
    typeof value === "string" &&
    (QA_RATINGS as readonly string[]).includes(value)
  );
}

/** A criterion rated partially or does-not-conform is a gap. */
export function isGap(rating: QaRating | null | undefined): boolean {
  return rating === "PARTIALLY_CONFORMS" || rating === "DOES_NOT_CONFORM";
}

/**
 * Evidence is required for every applicable rating (what was examined);
 * remarks are required for anything short of "Generally conforms" (why).
 */
export function validateRating(input: {
  rating: QaRating;
  evidence?: string | null;
  remarks?: string | null;
}): { ok: true } | { ok: false; error: string } {
  const evidence = input.evidence?.trim() ?? "";
  const remarks = input.remarks?.trim() ?? "";
  if (input.rating !== "NOT_APPLICABLE" && evidence.length === 0) {
    return { ok: false, error: "Record the evidence examined." };
  }
  if (input.rating !== "CONFORMS" && remarks.length === 0) {
    return {
      ok: false,
      error:
        input.rating === "NOT_APPLICABLE"
          ? "Give the reason this criterion does not apply."
          : "Remarks are required when a criterion does not fully conform.",
    };
  }
  return { ok: true };
}

/**
 * Overall-opinion thresholds, as shares of applicable criteria.
 * Does not conform: 20% or more of applicable criteria do not conform.
 * Generally conforms: no criterion does not conform and at most 10% are
 * partial. Anything between is Partially conforms.
 */
export const DOES_NOT_CONFORM_SHARE = 0.2;
export const GENERALLY_CONFORMS_MAX_PARTIAL_SHARE = 0.1;

export interface QaRatedRow {
  groupCode: string;
  rating: QaRating | null;
}

export interface QaGroupSummary {
  groupCode: string;
  total: number;
  rated: number;
  conforms: number;
  partial: number;
  doesNotConform: number;
  notApplicable: number;
  /** Conforming share of applicable rated criteria, 0–100, or null. */
  conformancePct: number | null;
}

export interface QaCycleSummary {
  total: number;
  rated: number;
  unrated: number;
  gaps: number;
  groups: QaGroupSummary[];
  /** Null until every criterion is rated, or when none is applicable. */
  overall: Exclude<QaRating, "NOT_APPLICABLE"> | null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function overallRating(counts: {
  conforms: number;
  partial: number;
  doesNotConform: number;
}): Exclude<QaRating, "NOT_APPLICABLE"> | null {
  const applicable = counts.conforms + counts.partial + counts.doesNotConform;
  if (applicable === 0) return null;
  if (counts.doesNotConform / applicable >= DOES_NOT_CONFORM_SHARE) {
    return "DOES_NOT_CONFORM";
  }
  if (
    counts.doesNotConform > 0 ||
    counts.partial / applicable > GENERALLY_CONFORMS_MAX_PARTIAL_SHARE
  ) {
    return "PARTIALLY_CONFORMS";
  }
  return "CONFORMS";
}

/** Group counts in first-seen order, plus the cycle totals and opinion. */
export function summariseCycle(rows: QaRatedRow[]): QaCycleSummary {
  const byGroup = new Map<string, QaGroupSummary>();
  for (const row of rows) {
    let g = byGroup.get(row.groupCode);
    if (!g) {
      g = {
        groupCode: row.groupCode,
        total: 0,
        rated: 0,
        conforms: 0,
        partial: 0,
        doesNotConform: 0,
        notApplicable: 0,
        conformancePct: null,
      };
      byGroup.set(row.groupCode, g);
    }
    g.total++;
    if (row.rating === null) continue;
    g.rated++;
    if (row.rating === "CONFORMS") g.conforms++;
    else if (row.rating === "PARTIALLY_CONFORMS") g.partial++;
    else if (row.rating === "DOES_NOT_CONFORM") g.doesNotConform++;
    else g.notApplicable++;
  }

  const totals = { conforms: 0, partial: 0, doesNotConform: 0 };
  const groups = [...byGroup.values()].map((g) => {
    const applicable = g.conforms + g.partial + g.doesNotConform;
    totals.conforms += g.conforms;
    totals.partial += g.partial;
    totals.doesNotConform += g.doesNotConform;
    return {
      ...g,
      conformancePct:
        applicable === 0 ? null : round1((g.conforms / applicable) * 100),
    };
  });

  const rated = rows.filter((r) => r.rating !== null).length;
  const unrated = rows.length - rated;
  return {
    total: rows.length,
    rated,
    unrated,
    gaps: totals.partial + totals.doesNotConform,
    groups,
    overall: unrated > 0 ? null : overallRating(totals),
  };
}

/** A cycle can be completed only when every criterion carries a rating. */
export function canCompleteCycle(
  summary: QaCycleSummary,
): { ok: true } | { ok: false; error: string } {
  if (summary.total === 0) {
    return { ok: false, error: "This cycle has no criteria." };
  }
  if (summary.unrated > 0) {
    return {
      ok: false,
      error: `${summary.unrated} criteria are not yet rated.`,
    };
  }
  return { ok: true };
}

// ─── Improvement actions ─────────────────────────────────────────────────────

export const QA_ACTION_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;

export type QaActionStatus = (typeof QA_ACTION_STATUSES)[number];

export const QA_ACTION_STATUS_LABELS: Record<QaActionStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const ACTION_TRANSITIONS: Record<QaActionStatus, QaActionStatus[]> = {
  OPEN: ["IN_PROGRESS", "COMPLETED", "CANCELLED"],
  IN_PROGRESS: ["OPEN", "COMPLETED", "CANCELLED"],
  COMPLETED: ["IN_PROGRESS"],
  CANCELLED: ["OPEN"],
};

export function canTransitionAction(
  from: QaActionStatus,
  to: QaActionStatus,
): boolean {
  return ACTION_TRANSITIONS[from].includes(to);
}

export function isActionOpen(status: QaActionStatus): boolean {
  return status === "OPEN" || status === "IN_PROGRESS";
}

/** UTC calendar day, so a date-only target compares by day, not by hour. */
function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Open past its target date, compared by calendar day. */
export function isActionOverdue(
  action: { status: QaActionStatus; targetDate: Date },
  asOf: Date,
): boolean {
  return (
    isActionOpen(action.status) && utcDay(action.targetDate) < utcDay(asOf)
  );
}

export interface QaGapInput {
  assessmentId: string;
  criterionCode: string;
  groupCode: string;
  rating: QaRating | null;
  actions: { status: QaActionStatus; targetDate: Date }[];
}

export interface QaGap {
  assessmentId: string;
  criterionCode: string;
  groupCode: string;
  rating: "PARTIALLY_CONFORMS" | "DOES_NOT_CONFORM";
  openActions: number;
  overdueActions: number;
  completedActions: number;
  /** No action raised at all, or every action cancelled. */
  unaddressed: boolean;
  /** At least one action and every live one completed. */
  remediated: boolean;
}

/** Gaps first by severity (does-not-conform before partial), then input order. */
export function buildGapList(rows: QaGapInput[], asOf: Date): QaGap[] {
  const gaps: QaGap[] = [];
  for (const row of rows) {
    if (!isGap(row.rating)) continue;
    const live = row.actions.filter((a) => a.status !== "CANCELLED");
    const openActions = live.filter((a) => isActionOpen(a.status)).length;
    const completedActions = live.filter(
      (a) => a.status === "COMPLETED",
    ).length;
    gaps.push({
      assessmentId: row.assessmentId,
      criterionCode: row.criterionCode,
      groupCode: row.groupCode,
      rating: row.rating as QaGap["rating"],
      openActions,
      overdueActions: live.filter((a) => isActionOverdue(a, asOf)).length,
      completedActions,
      unaddressed: live.length === 0,
      remediated: live.length > 0 && openActions === 0,
    });
  }
  const weight = (r: QaGap["rating"]) => (r === "DOES_NOT_CONFORM" ? 0 : 1);
  return gaps
    .map((g, i) => ({ g, i }))
    .sort((a, b) => weight(a.g.rating) - weight(b.g.rating) || a.i - b.i)
    .map(({ g }) => g);
}
