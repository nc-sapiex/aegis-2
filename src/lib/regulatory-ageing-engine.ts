/**
 * Ageing analysis and escalation triggers for regulatory observations
 * (SDD M19). Pure: callers pass `asOf`; no Prisma, no clock.
 *
 * Age runs from the date the bank received the observation. A para stops
 * ageing when the authority accepts the ATR (age is then frozen at
 * acceptance). Bands: 0–30, 31–90, 91–180, over 180 days.
 *
 * Escalation applies only while the bank owes a response (isAtrPending):
 *   L1  owners          — response due within 7 days, or aged 31–90 days
 *   L2  owners + CAE    — response overdue, or aged 91–180 days
 *   L3  owners + CAE + board (ACB) — aged over 180 days
 * A level is notified once; the stored escalationLevel suppresses repeats.
 */

import { isAtrClosed, isAtrPending } from "./atr-state-machine";

export const AGEING_BANDS = ["0-30", "31-90", "91-180", "180+"] as const;
export type AgeingBand = (typeof AGEING_BANDS)[number];

const BAND_LABELS: Record<AgeingBand, string> = {
  "0-30": "0–30 days",
  "31-90": "31–90 days",
  "91-180": "91–180 days",
  "180+": "Over 180 days",
};

export function ageingBandLabel(band: AgeingBand): string {
  return BAND_LABELS[band];
}

/** Days before the due date at which owners get a first reminder. */
export const DUE_SOON_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole calendar days from `from` to `to` (UTC dates), signed. */
export function calendarDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(
    from.getUTCFullYear(),
    from.getUTCMonth(),
    from.getUTCDate(),
  );
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((b - a) / MS_PER_DAY);
}

export function ageingBand(ageDays: number): AgeingBand {
  if (ageDays <= 30) return "0-30";
  if (ageDays <= 90) return "31-90";
  if (ageDays <= 180) return "91-180";
  return "180+";
}

export interface AgeingInput {
  dateReceived: Date;
  responseDueDate: Date | null;
  atrStatus: string;
  acceptedAt?: Date | null;
}

export interface AgeingResult {
  ageDays: number;
  band: AgeingBand;
  isOpen: boolean;
  /** Response still owed and the due date has passed. */
  overdue: boolean;
  /** Days past the due date (0 when not overdue). */
  daysOverdue: number;
  /** Days until the due date, when one is set and not yet passed. */
  daysToDue: number | null;
}

export function computeAgeing(item: AgeingInput, asOf: Date): AgeingResult {
  const closed = isAtrClosed(item.atrStatus);
  const end = closed && item.acceptedAt ? item.acceptedAt : asOf;
  const ageDays = Math.max(0, calendarDaysBetween(item.dateReceived, end));

  let overdue = false;
  let daysOverdue = 0;
  let daysToDue: number | null = null;
  if (item.responseDueDate && isAtrPending(item.atrStatus)) {
    const delta = calendarDaysBetween(item.responseDueDate, asOf);
    if (delta > 0) {
      overdue = true;
      daysOverdue = delta;
    } else {
      daysToDue = -delta;
    }
  }

  return {
    ageDays,
    band: ageingBand(ageDays),
    isOpen: !closed,
    overdue,
    daysOverdue,
    daysToDue,
  };
}

export type BandCounts = Record<AgeingBand, number>;

function emptyBands(): BandCounts {
  return { "0-30": 0, "31-90": 0, "91-180": 0, "180+": 0 };
}

export interface AgeingSummary {
  totalOpen: number;
  overdue: number;
  awaitingAuthority: number;
  closed: number;
  byBand: BandCounts;
  /** Open paras per source, per band. */
  bySource: Record<string, BandCounts>;
}

/** Open-item ageing matrix across sources, for the tracker and ACB view. */
export function summarizeAgeing(
  items: (AgeingInput & { source: string })[],
  asOf: Date,
): AgeingSummary {
  const summary: AgeingSummary = {
    totalOpen: 0,
    overdue: 0,
    awaitingAuthority: 0,
    closed: 0,
    byBand: emptyBands(),
    bySource: {},
  };

  for (const item of items) {
    const ageing = computeAgeing(item, asOf);
    if (!ageing.isOpen) {
      summary.closed++;
      continue;
    }
    summary.totalOpen++;
    if (ageing.overdue) summary.overdue++;
    if (item.atrStatus === "SUBMITTED") summary.awaitingAuthority++;
    summary.byBand[ageing.band]++;
    const row = (summary.bySource[item.source] ??= emptyBands());
    row[ageing.band]++;
  }

  return summary;
}

export type EscalationLevel = 0 | 1 | 2 | 3;
export type EscalationAudience = "OWNERS" | "CAE" | "BOARD";

export interface EscalationPlan {
  level: Exclude<EscalationLevel, 0>;
  notify: EscalationAudience[];
  reason: string;
}

const AUDIENCE: Record<1 | 2 | 3, EscalationAudience[]> = {
  1: ["OWNERS"],
  2: ["OWNERS", "CAE"],
  3: ["OWNERS", "CAE", "BOARD"],
};

/** The level a para has earned today, ignoring what was already sent. */
export function targetEscalationLevel(
  item: AgeingInput,
  asOf: Date,
): { level: EscalationLevel; reason: string } {
  if (!isAtrPending(item.atrStatus)) return { level: 0, reason: "" };
  const a = computeAgeing(item, asOf);

  if (a.band === "180+") {
    return { level: 3, reason: `Open ${a.ageDays} days without an ATR` };
  }
  if (a.overdue) {
    return {
      level: 2,
      reason: `ATR overdue by ${a.daysOverdue} day${a.daysOverdue === 1 ? "" : "s"}`,
    };
  }
  if (a.band === "91-180") {
    return { level: 2, reason: `Open ${a.ageDays} days without an ATR` };
  }
  if (a.daysToDue !== null && a.daysToDue <= DUE_SOON_DAYS) {
    return {
      level: 1,
      reason:
        a.daysToDue === 0
          ? "ATR due today"
          : `ATR due in ${a.daysToDue} day${a.daysToDue === 1 ? "" : "s"}`,
    };
  }
  if (a.band === "31-90") {
    return { level: 1, reason: `Open ${a.ageDays} days without an ATR` };
  }
  return { level: 0, reason: "" };
}

/**
 * Escalation to send now, or null when nothing new is due. Only a rise above
 * `currentLevel` triggers; callers persist the returned level.
 */
export function planEscalation(
  item: AgeingInput & { escalationLevel: number },
  asOf: Date,
): EscalationPlan | null {
  const target = targetEscalationLevel(item, asOf);
  if (target.level === 0 || target.level <= item.escalationLevel) return null;
  return {
    level: target.level,
    notify: AUDIENCE[target.level],
    reason: target.reason,
  };
}
