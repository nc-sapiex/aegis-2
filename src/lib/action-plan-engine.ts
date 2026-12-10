/**
 * Action plan engine (SDD M12) — partial closure, overdue ageing and the
 * Board consolidation. Pure: values in, values out. No Prisma, no clock —
 * every function that needs "today" takes `asOf`.
 *
 * Completion model:
 * - A milestone carries a % weight. A plan's non-cancelled milestone weights
 *   sum to 100 (validateMilestoneWeights). Plan completion is the completed
 *   share of the non-cancelled weight.
 * - A plan with no milestones is 0% until marked COMPLETED (then 100%).
 * - Issue completion is the plain mean of its active (non-cancelled) plans.
 * - An issue is PARTIALLY_CLOSED once any active plan is complete, and ready
 *   for closure when every active plan is.
 */

import type {
  IssueSeverity,
  IssueSource,
  IssueStatus,
} from "./issue-state-machine";
import { ISSUE_SEVERITIES, ISSUE_SOURCES } from "./issue-state-machine";

export const ACTION_PLAN_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type ActionPlanStatus = (typeof ACTION_PLAN_STATUSES)[number];

export const MILESTONE_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const ACTION_PLAN_PRIORITIES = [
  "IMMEDIATE",
  "SHORT_TERM",
  "MEDIUM_TERM",
  "LONG_TERM",
] as const;
export type ActionPlanPriority = (typeof ACTION_PLAN_PRIORITIES)[number];

export const ACTION_PLAN_STATUS_LABELS: Record<ActionPlanStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  PENDING: "Pending",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const PRIORITY_LABELS: Record<ActionPlanPriority, string> = {
  IMMEDIATE: "Immediate",
  SHORT_TERM: "Short term",
  MEDIUM_TERM: "Medium term",
  LONG_TERM: "Long term",
};

export interface MilestoneInput {
  weightPct: number;
  status: MilestoneStatus;
  targetDate: Date;
}

export interface PlanInput {
  status: ActionPlanStatus;
  milestones: MilestoneInput[];
}

// ─── Milestone weights ──────────────────────────────────────────────────────

export type WeightCheck = { valid: true } | { valid: false; reason: string };

/**
 * Non-cancelled milestone weights must be whole numbers 1–100 and sum to 100.
 * An empty list is valid (a plan need not have milestones).
 */
export function validateMilestoneWeights(
  milestones: Pick<MilestoneInput, "weightPct" | "status">[],
): WeightCheck {
  const active = milestones.filter((m) => m.status !== "CANCELLED");
  if (active.length === 0) return { valid: true };
  for (const m of active) {
    if (
      !Number.isInteger(m.weightPct) ||
      m.weightPct < 1 ||
      m.weightPct > 100
    ) {
      return {
        valid: false,
        reason: "Each milestone weight is a whole number from 1 to 100.",
      };
    }
  }
  const total = active.reduce((sum, m) => sum + m.weightPct, 0);
  if (total !== 100) {
    return {
      valid: false,
      reason: `Milestone weights must add up to 100 (now ${total}).`,
    };
  }
  return { valid: true };
}

/** Weight still unallocated on a plan, for the "add milestone" default. */
export function remainingWeight(
  milestones: Pick<MilestoneInput, "weightPct" | "status">[],
): number {
  const used = milestones
    .filter((m) => m.status !== "CANCELLED")
    .reduce((sum, m) => sum + m.weightPct, 0);
  return Math.max(0, 100 - used);
}

// ─── Plan and issue completion ──────────────────────────────────────────────

/** Plan completion, 0–100, rounded down. */
export function planCompletion(plan: PlanInput): number {
  if (plan.status === "CANCELLED") return 0;
  const active = plan.milestones.filter((m) => m.status !== "CANCELLED");
  if (active.length === 0) return plan.status === "COMPLETED" ? 100 : 0;
  const total = active.reduce((sum, m) => sum + m.weightPct, 0);
  if (total <= 0) return 0;
  const done = active
    .filter((m) => m.status === "COMPLETED")
    .reduce((sum, m) => sum + m.weightPct, 0);
  return Math.floor((done / total) * 100);
}

/**
 * Plan status implied by its milestones. A cancelled plan stays cancelled;
 * a plan with no milestones keeps the status it was given.
 */
export function derivePlanStatus(plan: PlanInput): ActionPlanStatus {
  if (plan.status === "CANCELLED") return "CANCELLED";
  const active = plan.milestones.filter((m) => m.status !== "CANCELLED");
  if (active.length === 0) return plan.status;
  if (active.every((m) => m.status === "COMPLETED")) return "COMPLETED";
  if (
    active.some((m) => m.status === "COMPLETED" || m.status === "IN_PROGRESS")
  )
    return "IN_PROGRESS";
  return "NOT_STARTED";
}

export interface IssueClosureSummary {
  totalPlans: number;
  activePlans: number;
  completedPlans: number;
  /** Mean completion of active plans, 0–100, rounded down. */
  completionPct: number;
  /** Some active plan has started (any progress at all). */
  anyProgress: boolean;
  /** At least one active plan and every active plan is complete. */
  readyForClosure: boolean;
}

export function summariseIssueClosure(plans: PlanInput[]): IssueClosureSummary {
  const active = plans.filter((p) => p.status !== "CANCELLED");
  const statuses = active.map(derivePlanStatus);
  const completions = active.map(planCompletion);
  const completedPlans = statuses.filter((s) => s === "COMPLETED").length;
  const completionPct =
    active.length === 0
      ? 0
      : Math.floor(completions.reduce((a, b) => a + b, 0) / active.length);
  return {
    totalPlans: plans.length,
    activePlans: active.length,
    completedPlans,
    completionPct,
    anyProgress:
      completedPlans > 0 ||
      statuses.some((s) => s === "IN_PROGRESS") ||
      completions.some((c) => c > 0),
    readyForClosure: active.length > 0 && completedPlans === active.length,
  };
}

/**
 * Where a non-terminal issue should sit given its plans. Terminal states are
 * returned unchanged: plans never reopen a closed or risk-accepted issue.
 */
export function deriveProgressStatus(
  current: IssueStatus,
  summary: IssueClosureSummary,
): IssueStatus {
  if (current === "CLOSED" || current === "ACCEPTED_RISK") return current;
  if (summary.activePlans === 0) return "OPEN";
  if (summary.completedPlans > 0) return "PARTIALLY_CLOSED";
  if (summary.anyProgress) return "IN_PROGRESS";
  return "ACTION_PLANNED";
}

// ─── Dates and ageing ───────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** UTC calendar-day number, so time of day never shifts a date by one. */
function dayNumber(d: Date): number {
  return Math.floor(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS,
  );
}

/** Whole days past `due` as of `asOf`; 0 when not yet past due. */
export function daysOverdue(due: Date | null, asOf: Date): number {
  if (!due) return 0;
  return Math.max(0, dayNumber(asOf) - dayNumber(due));
}

/** Whole days since `from`. */
export function ageInDays(from: Date, asOf: Date): number {
  return Math.max(0, dayNumber(asOf) - dayNumber(from));
}

export const AGEING_BUCKETS = [
  "NOT_DUE",
  "D1_30",
  "D31_60",
  "D61_90",
  "D90_PLUS",
] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

export const AGEING_BUCKET_LABELS: Record<AgeingBucket, string> = {
  NOT_DUE: "Not yet due",
  D1_30: "1–30 days overdue",
  D31_60: "31–60 days overdue",
  D61_90: "61–90 days overdue",
  D90_PLUS: "Over 90 days overdue",
};

export function ageingBucket(overdueDays: number): AgeingBucket {
  if (overdueDays <= 0) return "NOT_DUE";
  if (overdueDays <= 30) return "D1_30";
  if (overdueDays <= 60) return "D31_60";
  if (overdueDays <= 90) return "D61_90";
  return "D90_PLUS";
}

/** A plan's due date in force: the latest revision, else the original. */
export function effectiveDueDate(plan: {
  dueDate: Date;
  revisedDueDate: Date | null;
}): Date {
  return plan.revisedDueDate ?? plan.dueDate;
}

export function isMilestoneOverdue(m: MilestoneInput, asOf: Date): boolean {
  if (m.status === "COMPLETED" || m.status === "CANCELLED") return false;
  return daysOverdue(m.targetDate, asOf) > 0;
}

export function isPlanOverdue(
  plan: {
    status: ActionPlanStatus;
    dueDate: Date;
    revisedDueDate: Date | null;
  },
  asOf: Date,
): boolean {
  if (plan.status === "COMPLETED" || plan.status === "CANCELLED") return false;
  return daysOverdue(effectiveDueDate(plan), asOf) > 0;
}

// ─── Board consolidation ────────────────────────────────────────────────────

export interface BoardIssueInput {
  source: string;
  severity: string;
  status: IssueStatus;
  dueDate: Date | null;
}

export interface BoardSummary {
  /** Non-terminal issues. */
  open: number;
  overdue: number;
  bySource: Record<IssueSource, { open: number; overdue: number }>;
  bySeverity: Record<IssueSeverity, { open: number; overdue: number }>;
  byAgeing: Record<AgeingBucket, number>;
  /** Severity × ageing, for the Board's prioritised view. */
  severityAgeing: Record<IssueSeverity, Record<AgeingBucket, number>>;
}

function zeroAgeing(): Record<AgeingBucket, number> {
  return Object.fromEntries(AGEING_BUCKETS.map((b) => [b, 0])) as Record<
    AgeingBucket,
    number
  >;
}

/**
 * Consolidated Board/ACB view of open issues regardless of source. Closed and
 * risk-accepted issues are excluded. Unknown source values count as OTHER;
 * unknown severities as LOW.
 */
export function summariseBoard(
  issues: BoardIssueInput[],
  asOf: Date,
): BoardSummary {
  const bySource = Object.fromEntries(
    ISSUE_SOURCES.map((s) => [s, { open: 0, overdue: 0 }]),
  ) as BoardSummary["bySource"];
  const bySeverity = Object.fromEntries(
    ISSUE_SEVERITIES.map((s) => [s, { open: 0, overdue: 0 }]),
  ) as BoardSummary["bySeverity"];
  const severityAgeing = Object.fromEntries(
    ISSUE_SEVERITIES.map((s) => [s, zeroAgeing()]),
  ) as BoardSummary["severityAgeing"];
  const byAgeing = zeroAgeing();

  let open = 0;
  let overdue = 0;
  for (const issue of issues) {
    if (issue.status === "CLOSED" || issue.status === "ACCEPTED_RISK") continue;
    const source = (ISSUE_SOURCES as readonly string[]).includes(issue.source)
      ? (issue.source as IssueSource)
      : "OTHER";
    const severity = (ISSUE_SEVERITIES as readonly string[]).includes(
      issue.severity,
    )
      ? (issue.severity as IssueSeverity)
      : "LOW";
    const bucket = ageingBucket(daysOverdue(issue.dueDate, asOf));
    const isOverdue = bucket !== "NOT_DUE";

    open += 1;
    bySource[source].open += 1;
    bySeverity[severity].open += 1;
    byAgeing[bucket] += 1;
    severityAgeing[severity][bucket] += 1;
    if (isOverdue) {
      overdue += 1;
      bySource[source].overdue += 1;
      bySeverity[severity].overdue += 1;
    }
  }
  return { open, overdue, bySource, bySeverity, byAgeing, severityAgeing };
}

// ─── Issue code ─────────────────────────────────────────────────────────────

/** ISS-2026-0042. Sequence is per tenant per year, zero-padded to 4. */
export function formatIssueCode(year: number, seq: number): string {
  return `ISS-${year}-${String(seq).padStart(4, "0")}`;
}

/** Next sequence after the highest existing code of that year (or 1). */
export function nextIssueSeq(lastCode: string | null, year: number): number {
  if (!lastCode) return 1;
  const match = /^ISS-(\d{4})-(\d+)$/.exec(lastCode);
  if (!match || Number(match[1]) !== year) return 1;
  return Number(match[2]) + 1;
}
