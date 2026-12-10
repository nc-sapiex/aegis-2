/**
 * M20 governance scheduling engine (SDD pp. 67–68).
 *
 * Pure: takes values, returns values. No Prisma, no clock — every function
 * that needs "today" takes it as an argument. Dates are handled as UTC
 * calendar days (time of day is discarded).
 *
 * Periods follow the Indian financial year (April–March):
 * - MONTHLY      calendar month, key "2026-07"
 * - QUARTERLY    FY quarter, key "2026-Q2" (FY 2026-27, Jul–Sep)
 * - HALF_YEARLY  FY half, key "2026-H1" (Apr–Sep) / "2026-H2" (Oct–Mar)
 * - ANNUAL       FY, key "2026-FY" (Apr 2026–Mar 2027)
 *
 * A review falls due `dueDayOffset` days after its period ends.
 */

export const REVIEW_FREQUENCIES = [
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "ANNUAL",
] as const;
export type ReviewFrequency = (typeof REVIEW_FREQUENCIES)[number];

export const MEETING_FREQUENCIES = [
  ...REVIEW_FREQUENCIES,
  "AS_REQUIRED",
] as const;
export type MeetingFrequency = (typeof MEETING_FREQUENCIES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

// ─── Date helpers ───────────────────────────────────────────────────────────

/** UTC midnight of the given instant's calendar day. */
export function toDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function utc(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day));
}

export function addDays(date: Date, days: number): Date {
  return new Date(toDay(date).getTime() + days * DAY_MS);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((toDay(to).getTime() - toDay(from).getTime()) / DAY_MS);
}

/** Add calendar months, clamping to the last day of a shorter month. */
export function addMonthsClamped(date: Date, months: number): Date {
  const d = toDay(date);
  const target = d.getUTCMonth() + months;
  const year = d.getUTCFullYear() + Math.floor(target / 12);
  const month = ((target % 12) + 12) % 12;
  const lastDay = utc(year, month + 1, 0).getUTCDate();
  return utc(year, month, Math.min(d.getUTCDate(), lastDay));
}

/** Start year of the Indian FY containing `date` (Apr 2026 → 2026, Feb 2027 → 2026). */
export function fiscalYearOf(date: Date): number {
  const d = toDay(date);
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

// ─── Periods ────────────────────────────────────────────────────────────────

export interface ReviewPeriod {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function fyLabel(fy: number): string {
  return `FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
}

/** The period of `frequency` that contains `date`. */
export function periodContaining(
  frequency: ReviewFrequency,
  date: Date,
): ReviewPeriod {
  const d = toDay(date);
  const fy = fiscalYearOf(d);
  switch (frequency) {
    case "MONTHLY": {
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      return {
        key: `${y}-${String(m + 1).padStart(2, "0")}`,
        label: `${MONTHS[m]} ${y}`,
        start: utc(y, m, 1),
        end: utc(y, m + 1, 0),
      };
    }
    case "QUARTERLY": {
      // FY month index: Apr = 0 … Mar = 11
      const fyMonth = (d.getUTCMonth() + 9) % 12;
      const q = Math.floor(fyMonth / 3); // 0..3
      const startMonth = 3 + q * 3; // months from Jan of fy
      const start = utc(fy, startMonth, 1);
      return {
        key: `${fy}-Q${q + 1}`,
        label: `Q${q + 1} ${fyLabel(fy)}`,
        start,
        end: utc(fy, startMonth + 3, 0),
      };
    }
    case "HALF_YEARLY": {
      const fyMonth = (d.getUTCMonth() + 9) % 12;
      const h = fyMonth < 6 ? 0 : 1;
      const startMonth = 3 + h * 6;
      return {
        key: `${fy}-H${h + 1}`,
        label: `H${h + 1} ${fyLabel(fy)}`,
        start: utc(fy, startMonth, 1),
        end: utc(fy, startMonth + 6, 0),
      };
    }
    case "ANNUAL":
      return {
        key: `${fy}-FY`,
        label: fyLabel(fy),
        start: utc(fy, 3, 1),
        end: utc(fy + 1, 3, 0),
      };
  }
}

/** The period immediately after `period`. */
export function nextPeriod(
  frequency: ReviewFrequency,
  period: ReviewPeriod,
): ReviewPeriod {
  return periodContaining(frequency, addDays(period.end, 1));
}

export const PERIODS_PER_YEAR: Record<ReviewFrequency, number> = {
  MONTHLY: 12,
  QUARTERLY: 4,
  HALF_YEARLY: 2,
  ANNUAL: 1,
};

// ─── Board review calendar ──────────────────────────────────────────────────

export type ReviewStatus = "COMPLETED" | "OVERDUE" | "DUE_SOON" | "UPCOMING";

export interface ReviewItemInput {
  id: string;
  title: string;
  frequency: ReviewFrequency;
  dueDayOffset: number;
  isActive?: boolean;
  /**
   * Occurrences due before this day are not tracked (typically the day the
   * item was added), so a new item does not arrive with a year of overdue
   * history.
   */
  activeFrom?: Date | null;
}

export interface ReviewCompletionInput {
  reviewItemId: string;
  periodKey: string;
  completedAt: Date;
}

export interface ReviewOccurrence {
  reviewItemId: string;
  title: string;
  frequency: ReviewFrequency;
  periodKey: string;
  periodLabel: string;
  periodEnd: Date;
  dueDate: Date;
  status: ReviewStatus;
  completedAt: Date | null;
  completedLate: boolean;
  daysOverdue: number;
}

export function reviewStatus(
  dueDate: Date,
  completedAt: Date | null,
  today: Date,
  dueSoonDays = 14,
): ReviewStatus {
  if (completedAt) return "COMPLETED";
  const days = daysBetween(today, dueDate);
  if (days < 0) return "OVERDUE";
  if (days <= dueSoonDays) return "DUE_SOON";
  return "UPCOMING";
}

/**
 * Every occurrence of the active review items whose due date falls in
 * [from, to], each matched to its completion. Sorted by due date, then title.
 */
export function buildReviewCalendar(
  items: ReviewItemInput[],
  completions: ReviewCompletionInput[],
  window: { from: Date; to: Date; today: Date; dueSoonDays?: number },
): ReviewOccurrence[] {
  const from = toDay(window.from);
  const to = toDay(window.to);
  const done = new Map<string, Date>();
  for (const c of completions) {
    done.set(`${c.reviewItemId}|${c.periodKey}`, toDay(c.completedAt));
  }

  const out: ReviewOccurrence[] = [];
  for (const item of items) {
    if (item.isActive === false) continue;
    // Start from the period whose due date could be the first one >= from.
    let period = periodContaining(
      item.frequency,
      addDays(from, -Math.max(0, item.dueDayOffset)),
    );
    // Guard against pathological windows: at most 12 * span-years + 2 steps.
    for (let i = 0; i < 1000; i++) {
      const dueDate = addDays(period.end, item.dueDayOffset);
      if (dueDate > to) break;
      const tracked = !item.activeFrom || dueDate >= toDay(item.activeFrom);
      if (dueDate >= from && tracked) {
        const completedAt = done.get(`${item.id}|${period.key}`) ?? null;
        const status = reviewStatus(
          dueDate,
          completedAt,
          window.today,
          window.dueSoonDays,
        );
        out.push({
          reviewItemId: item.id,
          title: item.title,
          frequency: item.frequency,
          periodKey: period.key,
          periodLabel: period.label,
          periodEnd: period.end,
          dueDate,
          status,
          completedAt,
          completedLate: completedAt !== null && completedAt > dueDate,
          daysOverdue:
            status === "OVERDUE" ? daysBetween(dueDate, window.today) : 0,
        });
      }
      period = nextPeriod(item.frequency, period);
    }
  }
  return out.sort(
    (a, b) =>
      a.dueDate.getTime() - b.dueDate.getTime() ||
      a.title.localeCompare(b.title),
  );
}

/** Counts by status, for the calendar header and the ACB workspace. */
export function summarizeCalendar(
  occurrences: ReviewOccurrence[],
): Record<ReviewStatus, number> {
  const counts: Record<ReviewStatus, number> = {
    COMPLETED: 0,
    OVERDUE: 0,
    DUE_SOON: 0,
    UPCOMING: 0,
  };
  for (const o of occurrences) counts[o.status]++;
  return counts;
}

/**
 * RBI's suggested list of items to be placed before the Board / ACB
 * (SDD p67). Seeded per tenant on first use of the calendar. "Fraud cases
 * and vigilance" arise as they occur; the calendar tracks its quarterly
 * summary.
 */
export const DEFAULT_BOARD_REVIEW_ITEMS: ReadonlyArray<{
  code: string;
  title: string;
  category: string;
  frequency: ReviewFrequency;
  committeeType: "BOARD" | "ACB";
  dataSource: string;
}> = [
  {
    code: "ASSET_QUALITY_NPA",
    title: "Asset quality and NPA review",
    category: "ASSET_QUALITY",
    frequency: "QUARTERLY",
    committeeType: "BOARD",
    dataSource: "IRAC engine; presentation and minutes upload",
  },
  {
    code: "INVESTMENT_PORTFOLIO",
    title: "Investment portfolio review",
    category: "INVESTMENT",
    frequency: "QUARTERLY",
    committeeType: "BOARD",
    dataSource: "Treasury audit module; non-SLR compliance status",
  },
  {
    code: "AUDIT_FOLLOW_UP",
    title: "Audit follow-up status",
    category: "AUDIT_FOLLOW_UP",
    frequency: "QUARTERLY",
    committeeType: "ACB",
    dataSource: "Issue register across all assurance sources",
  },
  {
    code: "RISK_MANAGEMENT",
    title: "Risk management review",
    category: "RISK",
    frequency: "QUARTERLY",
    committeeType: "BOARD",
    dataSource: "RAM scores, KRI dashboard, inter-bank exposure status",
  },
  {
    code: "POLICY_REVIEW",
    title: "Policy review status",
    category: "POLICY",
    frequency: "ANNUAL",
    committeeType: "BOARD",
    dataSource: "Policy library overdue reviews; minutes linkage",
  },
  {
    code: "IT_CYBER_SECURITY",
    title: "IT / cyber security review",
    category: "IT_CYBER",
    frequency: "HALF_YEARLY",
    committeeType: "BOARD",
    dataSource: "IS audit findings, incident reports, DR drill status",
  },
  {
    code: "FRAUD_VIGILANCE",
    title: "Fraud cases and vigilance (quarterly summary)",
    category: "FRAUD",
    frequency: "QUARTERLY",
    committeeType: "ACB",
    dataSource: "Issue register with fraud case tracking",
  },
];

// ─── Policy review ──────────────────────────────────────────────────────────

export type PolicyReviewState = "NOT_SET" | "CURRENT" | "DUE_SOON" | "OVERDUE";
export type PolicyReminderStage = "DUE_30" | "DUE_7" | "OVERDUE";

/** Next review date: the base date (approval or last review) plus the cycle. */
export function computeNextReviewDue(
  baseDate: Date,
  reviewFrequencyMonths: number,
): Date {
  return addMonthsClamped(baseDate, Math.max(1, reviewFrequencyMonths));
}

export function policyReviewState(
  nextReviewDue: Date | null,
  today: Date,
  dueSoonDays = 30,
): PolicyReviewState {
  if (!nextReviewDue) return "NOT_SET";
  const days = daysBetween(today, nextReviewDue);
  if (days < 0) return "OVERDUE";
  if (days <= dueSoonDays) return "DUE_SOON";
  return "CURRENT";
}

/**
 * Which reminder a policy owner should hold today: 30 days out, 7 days out,
 * or overdue. `null` when no reminder applies. The job de-duplicates by
 * stage, so each stage is sent once per review cycle.
 */
export function policyReminderStage(
  nextReviewDue: Date | null,
  today: Date,
): PolicyReminderStage | null {
  if (!nextReviewDue) return null;
  const days = daysBetween(today, nextReviewDue);
  if (days < 0) return "OVERDUE";
  if (days <= 7) return "DUE_7";
  if (days <= 30) return "DUE_30";
  return null;
}

export interface PolicyVersionInput {
  version: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

/**
 * The version in force on `date` (effectiveTo inclusive), so an auditor can
 * tell which text applied during an audit period. When ranges overlap the
 * latest effectiveFrom wins.
 */
export function versionInEffectOn<T extends PolicyVersionInput>(
  versions: T[],
  date: Date,
): T | null {
  const d = toDay(date);
  let best: T | null = null;
  for (const v of versions) {
    const from = toDay(v.effectiveFrom);
    if (from > d) continue;
    if (v.effectiveTo && toDay(v.effectiveTo) < d) continue;
    if (!best || from > toDay(best.effectiveFrom)) best = v;
  }
  return best;
}

/** effectiveTo for the outgoing version when a new one takes effect. */
export function supersededEffectiveTo(newEffectiveFrom: Date): Date {
  return addDays(newEffectiveFrom, -1);
}

/** Next version label: "1.0" → "2.0", "2.3" → "3.0", "v4" → "5.0". */
export function nextVersionLabel(current: string | null): string {
  const major = current ? Number.parseInt(current.replace(/^\D*/, ""), 10) : 0;
  return `${Number.isFinite(major) ? major + 1 : 1}.0`;
}

// ─── Committees ─────────────────────────────────────────────────────────────

export interface MeetingCadence {
  required: number;
  requiredToDate: number;
  held: number;
  shortfall: number;
}

/**
 * Meetings held in the FY containing `today` against the committee's
 * cadence. `requiredToDate` pro-rates the annual requirement by whole FY
 * months elapsed.
 */
export function meetingCadence(
  frequency: MeetingFrequency | null,
  minMeetingsPerYear: number | null,
  heldMeetingDates: Date[],
  today: Date,
): MeetingCadence {
  const fy = fiscalYearOf(today);
  const fyStart = utc(fy, 3, 1);
  const fyEnd = utc(fy + 1, 3, 0);
  const required =
    minMeetingsPerYear ??
    (frequency && frequency !== "AS_REQUIRED"
      ? PERIODS_PER_YEAR[frequency]
      : 0);
  const t = toDay(today);
  const monthsElapsed = (t.getUTCFullYear() - fy) * 12 + t.getUTCMonth() - 3; // full months before this one
  const requiredToDate = Math.floor((required * monthsElapsed) / 12);
  const held = heldMeetingDates.filter((d) => {
    const day = toDay(d);
    return day >= fyStart && day <= fyEnd && day <= t;
  }).length;
  return {
    required,
    requiredToDate,
    held,
    shortfall: Math.max(0, requiredToDate - held),
  };
}

export function isQuorumMet(
  presentCount: number,
  quorum: number | null,
): boolean | null {
  if (quorum === null || quorum <= 0) return null;
  return presentCount >= quorum;
}

export interface CompositionMember {
  role: string;
  isFinanceExpert: boolean;
}

/** Plain-language composition gaps for the committee registry. */
export function compositionFlags(
  committeeType: string,
  members: CompositionMember[],
  quorum: number | null,
): string[] {
  const flags: string[] = [];
  const voting = members.filter((m) => m.role !== "INVITEE");
  if (!members.some((m) => m.role === "CHAIRMAN")) {
    flags.push("No chair appointed");
  }
  if (committeeType === "ACB" && !voting.some((m) => m.isFinanceExpert)) {
    flags.push("No CA or finance expert on the ACB");
  }
  if (quorum !== null && quorum > 0 && voting.length < quorum) {
    flags.push(`Fewer members (${voting.length}) than the quorum (${quorum})`);
  }
  return flags;
}
