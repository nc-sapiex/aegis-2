/**
 * Internal audit effectiveness KPIs (SDD M13, "Audit Function Health").
 *
 * Pure: the caller loads engagements, compliance items, observations and
 * team assignments for a period and passes them in with `asOf`. No Prisma,
 * no clock. A KPI with no denominator returns `value: null` ("No data"),
 * never 0 — an empty year is not a failing year.
 *
 * Definitions (each KPI also carries its own `definition` string for the UI):
 *
 * Planned end: AuditEngagement.completionDate when set, else the end of the
 * engagement's plan quarter (plannedEndFor). Engagements created today do
 * not store completionDate, so the quarter end is the usual source.
 *
 * - Plan completion: of non-cancelled engagements due by `asOf` (planned
 *   completion date on or before the earlier of `asOf` and period end), the
 *   share COMPLETED. An engagement with no planned completion date is due
 *   only once the period has ended.
 * - Audits on time: of COMPLETED engagements with both a planned completion
 *   date and an actual end date, the share that ended on or before the
 *   planned date.
 * - Average days to report: mean calendar days from actual start to report
 *   issue, over engagements with both dates.
 * - Compliance closure within SLA: of compliance items due in the period and
 *   either due by `asOf` or already closed, the share closed on or before
 *   their due date.
 * - High-severity resolution: the same, restricted to HIGH and CRITICAL.
 * - Repeat-finding rate: of non-draft observations raised in the period, the
 *   share marked as a repeat of an earlier observation.
 * - Auditor utilisation: working days (Mon–Fri) each auditor spent on an
 *   engagement's fieldwork (actual start to actual end, or `asOf` if still
 *   running), overlaps counted once, over auditors × working days in the
 *   period to `asOf`.
 */

export type KpiKey =
  | "plan_completion"
  | "audits_on_time"
  | "avg_days_to_report"
  | "compliance_closure_sla"
  | "high_severity_resolution"
  | "repeat_finding_rate"
  | "auditor_utilisation";

export type KpiUnit = "percent" | "days";

export type KpiState =
  "WITHIN_TARGET" | "BELOW_TARGET" | "ABOVE_TARGET" | "NO_DATA";

export interface KpiTarget {
  min?: number;
  max?: number;
}

export interface KpiResult {
  key: KpiKey;
  label: string;
  definition: string;
  unit: KpiUnit;
  value: number | null;
  numerator: number;
  denominator: number;
  target: KpiTarget;
  /** Which side of the target is bad: "low" (value under min), "high", or "both". */
  badWhen: "low" | "high" | "both";
  state: KpiState;
}

export interface KpiEngagementInput {
  status: string;
  /** Planned completion: completionDate, else the plan quarter's end (plannedEndFor). */
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  reportIssuedAt: Date | null;
}

export interface KpiComplianceInput {
  dueDate: Date;
  closedAt: Date | null;
  severity: string | null;
}

export interface KpiObservationInput {
  status: string;
  isRepeat: boolean;
}

export interface KpiAssignmentInput {
  userId: string;
  start: Date | null;
  end: Date | null;
}

export interface KpiInputs {
  period: { from: Date; to: Date };
  asOf: Date;
  /** Engagements on the period's audit plan. */
  engagements: KpiEngagementInput[];
  /** Compliance items due in the period. */
  complianceItems: KpiComplianceInput[];
  /** Observations raised in the period. */
  observations: KpiObservationInput[];
  /** Number of auditors available in the period (active audit-role users). */
  auditorCount: number;
  /** Team assignments on engagements that overlap the period. */
  assignments: KpiAssignmentInput[];
}

export const KPI_TARGETS: Record<KpiKey, KpiTarget> = {
  plan_completion: { min: 90, max: 100 },
  audits_on_time: { min: 90 },
  avg_days_to_report: { min: 15, max: 25 },
  compliance_closure_sla: { min: 80 },
  high_severity_resolution: { min: 85 },
  repeat_finding_rate: { max: 15 },
  auditor_utilisation: { min: 75, max: 85 },
};

const DAY_MS = 86_400_000;

export type FiscalQuarter =
  "Q1_APR_JUN" | "Q2_JUL_SEP" | "Q3_OCT_DEC" | "Q4_JAN_MAR";

/** Last day (UTC midnight) of a fiscal quarter; fiscalYear 2025 = FY 2025-26. */
export function fiscalQuarterEnd(
  fiscalYear: number,
  quarter: FiscalQuarter,
): Date {
  switch (quarter) {
    case "Q1_APR_JUN":
      return new Date(Date.UTC(fiscalYear, 5, 30));
    case "Q2_JUL_SEP":
      return new Date(Date.UTC(fiscalYear, 8, 30));
    case "Q3_OCT_DEC":
      return new Date(Date.UTC(fiscalYear, 11, 31));
    case "Q4_JAN_MAR":
      return new Date(Date.UTC(fiscalYear + 1, 2, 31));
  }
}

/** Fiscal year as UTC calendar days: 1 Apr to 31 Mar. */
export function fiscalYearPeriod(fiscalYear: number): { from: Date; to: Date } {
  return {
    from: new Date(Date.UTC(fiscalYear, 3, 1)),
    to: new Date(Date.UTC(fiscalYear + 1, 2, 31)),
  };
}

/**
 * Planned end of an engagement: its own completion date, else the plan's
 * end date, else the end of its plan quarter.
 */
export function plannedEndFor(e: {
  completionDate: Date | null;
  plan: { year: number; quarter: FiscalQuarter; endDate: Date | null };
}): Date {
  return (
    e.completionDate ??
    e.plan.endDate ??
    fiscalQuarterEnd(e.plan.year, e.plan.quarter)
  );
}

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function pct(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : round1((numerator / denominator) * 100);
}

export function kpiState(value: number | null, target: KpiTarget): KpiState {
  if (value === null) return "NO_DATA";
  if (target.min !== undefined && value < target.min) return "BELOW_TARGET";
  if (target.max !== undefined && value > target.max) return "ABOVE_TARGET";
  return "WITHIN_TARGET";
}

function result(
  key: KpiKey,
  label: string,
  definition: string,
  unit: KpiUnit,
  value: number | null,
  numerator: number,
  denominator: number,
  badWhen: KpiResult["badWhen"],
): KpiResult {
  const target = KPI_TARGETS[key];
  return {
    key,
    label,
    definition,
    unit,
    value,
    numerator,
    denominator,
    target,
    badWhen,
    state: kpiState(value, target),
  };
}

export function planCompletion(
  engagements: KpiEngagementInput[],
  period: { from: Date; to: Date },
  asOf: Date,
): KpiResult {
  const cutoff = Math.min(utcDay(asOf), utcDay(period.to));
  const periodEnded = utcDay(asOf) >= utcDay(period.to);
  const due = engagements.filter((e) => {
    if (e.status === "CANCELLED") return false;
    if (e.plannedEnd === null) return periodEnded;
    return utcDay(e.plannedEnd) <= cutoff;
  });
  const done = due.filter((e) => e.status === "COMPLETED").length;
  return result(
    "plan_completion",
    "Plan completion",
    "Engagements completed, of those due by today on the annual plan",
    "percent",
    pct(done, due.length),
    done,
    due.length,
    "low",
  );
}

export function auditsOnTime(engagements: KpiEngagementInput[]): KpiResult {
  const measured = engagements.filter(
    (e) =>
      e.status === "COMPLETED" && e.plannedEnd !== null && e.actualEnd !== null,
  );
  const onTime = measured.filter(
    (e) => utcDay(e.actualEnd!) <= utcDay(e.plannedEnd!),
  ).length;
  return result(
    "audits_on_time",
    "Audits on time",
    "Completed engagements that ended by their planned date (or plan quarter end)",
    "percent",
    pct(onTime, measured.length),
    onTime,
    measured.length,
    "low",
  );
}

export function avgDaysToReport(engagements: KpiEngagementInput[]): KpiResult {
  const measured = engagements.filter(
    (e) => e.actualStart !== null && e.reportIssuedAt !== null,
  );
  const totalDays = measured.reduce(
    (sum, e) =>
      sum +
      Math.max(
        0,
        (utcDay(e.reportIssuedAt!) - utcDay(e.actualStart!)) / DAY_MS,
      ),
    0,
  );
  return result(
    "avg_days_to_report",
    "Average days to report",
    "Calendar days from fieldwork start to report issue",
    "days",
    measured.length === 0 ? null : round1(totalDays / measured.length),
    totalDays,
    measured.length,
    "both",
  );
}

function closureWithinSla(
  items: KpiComplianceInput[],
  period: { from: Date; to: Date },
  asOf: Date,
): { numerator: number; denominator: number } {
  const from = utcDay(period.from);
  const to = utcDay(period.to);
  const today = utcDay(asOf);
  const measured = items.filter((i) => {
    const due = utcDay(i.dueDate);
    if (due < from || due > to) return false;
    return due <= today || i.closedAt !== null;
  });
  const within = measured.filter(
    (i) => i.closedAt !== null && utcDay(i.closedAt) <= utcDay(i.dueDate),
  ).length;
  return { numerator: within, denominator: measured.length };
}

export function complianceClosureSla(
  items: KpiComplianceInput[],
  period: { from: Date; to: Date },
  asOf: Date,
): KpiResult {
  const { numerator, denominator } = closureWithinSla(items, period, asOf);
  return result(
    "compliance_closure_sla",
    "Compliance closure within SLA",
    "Compliance items closed on or before their due date, of those due so far",
    "percent",
    pct(numerator, denominator),
    numerator,
    denominator,
    "low",
  );
}

export function highSeverityResolution(
  items: KpiComplianceInput[],
  period: { from: Date; to: Date },
  asOf: Date,
): KpiResult {
  const high = items.filter(
    (i) => i.severity === "HIGH" || i.severity === "CRITICAL",
  );
  const { numerator, denominator } = closureWithinSla(high, period, asOf);
  return result(
    "high_severity_resolution",
    "High-severity resolution",
    "High and critical compliance items closed within their due date",
    "percent",
    pct(numerator, denominator),
    numerator,
    denominator,
    "low",
  );
}

export function repeatFindingRate(
  observations: KpiObservationInput[],
): KpiResult {
  const counted = observations.filter((o) => o.status !== "DRAFT");
  const repeats = counted.filter((o) => o.isRepeat).length;
  return result(
    "repeat_finding_rate",
    "Repeat-finding rate",
    "Observations raised in the period that repeat an earlier finding",
    "percent",
    pct(repeats, counted.length),
    repeats,
    counted.length,
    "high",
  );
}

/** Mon–Fri days in [fromDay, toDay], both UTC-day timestamps, inclusive. */
function workingDaysBetween(fromDay: number, toDay: number): Set<number> {
  const days = new Set<number>();
  for (let t = fromDay; t <= toDay; t += DAY_MS) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) days.add(t);
  }
  return days;
}

export function auditorUtilisation(
  auditorCount: number,
  assignments: KpiAssignmentInput[],
  period: { from: Date; to: Date },
  asOf: Date,
): KpiResult {
  const windowFrom = utcDay(period.from);
  const windowTo = Math.min(utcDay(period.to), utcDay(asOf));
  const available =
    windowTo < windowFrom
      ? 0
      : auditorCount * workingDaysBetween(windowFrom, windowTo).size;

  const perUser = new Map<string, Set<number>>();
  for (const a of assignments) {
    if (a.start === null) continue;
    const from = Math.max(utcDay(a.start), windowFrom);
    const to = Math.min(utcDay(a.end ?? asOf), windowTo);
    if (to < from) continue;
    let days = perUser.get(a.userId);
    if (!days) {
      days = new Set();
      perUser.set(a.userId, days);
    }
    for (const d of workingDaysBetween(from, to)) days.add(d);
  }
  const productive = [...perUser.values()].reduce((s, d) => s + d.size, 0);

  return result(
    "auditor_utilisation",
    "Auditor utilisation",
    "Fieldwork days on engagements, of working days available to auditors",
    "percent",
    pct(productive, available),
    productive,
    available,
    "both",
  );
}

/** All seven KPIs in display order. */
export function computeIaKpis(inputs: KpiInputs): KpiResult[] {
  const { period, asOf } = inputs;
  return [
    planCompletion(inputs.engagements, period, asOf),
    auditsOnTime(inputs.engagements),
    avgDaysToReport(inputs.engagements),
    complianceClosureSla(inputs.complianceItems, period, asOf),
    highSeverityResolution(inputs.complianceItems, period, asOf),
    repeatFindingRate(inputs.observations),
    auditorUtilisation(inputs.auditorCount, inputs.assignments, period, asOf),
  ];
}

/**
 * SDD KPIs AEGIS has no data source for yet. Shown on the dashboard as "Not
 * measured" so the gap is visible rather than silently dropped.
 */
export const UNMEASURED_KPIS: {
  label: string;
  target: string;
  reason: string;
}[] = [
  {
    label: "Stakeholder satisfaction",
    target: "> 3.5 of 5",
    reason: "No auditee survey is recorded in AEGIS.",
  },
  {
    label: "Data analytics coverage",
    target: "> 60%",
    reason: "Continuous monitoring coverage is not recorded yet.",
  },
  {
    label: "Workpaper quality score",
    target: "> 90%",
    reason: "Reviewer acceptance without rework is not recorded.",
  },
  {
    label: "Training hours per auditor",
    target: "> 40 hours",
    reason: "Auditor training hours are not recorded.",
  },
];
