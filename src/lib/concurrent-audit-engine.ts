/**
 * Concurrent audit (SDD M15, p.60) — pure rules.
 *
 * Periods, checkpoint parsing, entry validation, the serious-irregularity
 * escalation decision, escalation recipients and the monthly summary. Takes
 * values and returns values: no Prisma, no clock. Dates are handled as
 * ISO calendar dates (YYYY-MM-DD, UTC) so a period never drifts with the
 * server's timezone.
 */

import { z } from "zod";

// ─── Scope areas ────────────────────────────────────────────────────────────

export const SCOPE_AREAS = [
  "CASH",
  "INVESTMENTS",
  "ADVANCES",
  "DEPOSITS",
  "OFF_BS",
  "REVENUE_LEAKAGE",
  "HOUSEKEEPING",
  "EDP",
] as const;

export type ScopeArea = (typeof SCOPE_AREAS)[number];

export const SCOPE_AREA_LABELS: Record<ScopeArea, string> = {
  CASH: "Cash & vault",
  INVESTMENTS: "Investments & treasury",
  ADVANCES: "Advances",
  DEPOSITS: "Deposits & KYC/AML",
  OFF_BS: "Off-balance sheet",
  REVENUE_LEAKAGE: "Revenue leakage",
  HOUSEKEEPING: "Housekeeping",
  EDP: "EDP controls",
};

export function scopeAreaLabel(area: string): string {
  return (SCOPE_AREA_LABELS as Record<string, string>)[area] ?? area;
}

// ─── Checkpoints (ConcurrentAuditTemplate.checklistItems) ───────────────────

export const CheckpointSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Checkpoint code is required")
    .max(20, "Checkpoint code must be 20 characters or fewer"),
  text: z
    .string()
    .trim()
    .min(3, "Checkpoint text is required")
    .max(500, "Checkpoint text must be 500 characters or fewer"),
});

export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const ChecklistSchema = z
  .array(CheckpointSchema)
  .min(1, "A template needs at least one checkpoint")
  .max(100, "A template may hold at most 100 checkpoints")
  .refine(
    (items) => new Set(items.map((i) => i.code)).size === items.length,
    "Checkpoint codes must be unique within a template",
  );

/**
 * Read a template's stored checklist. Malformed rows are dropped rather than
 * thrown on, so one bad hand edit never blanks the workbench.
 */
export function parseChecklist(value: unknown): Checkpoint[] {
  if (!Array.isArray(value)) return [];
  const out: Checkpoint[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const parsed = CheckpointSchema.safeParse(raw);
    if (parsed.success && !seen.has(parsed.data.code)) {
      seen.add(parsed.data.code);
      out.push(parsed.data);
    }
  }
  return out;
}

// ─── Periods ────────────────────────────────────────────────────────────────

export type Periodicity = "WEEKLY" | "MONTHLY";

export interface Period {
  /** ISO date, inclusive. */
  start: string;
  /** ISO date, inclusive. */
  end: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseIso(value: string): Date {
  if (!isIsoDate(value)) throw new Error(`Invalid ISO date: ${value}`);
  return new Date(`${value}T00:00:00Z`);
}

/** The period containing `date`. Weeks run Monday to Sunday. */
export function periodContaining(
  date: string,
  periodicity: Periodicity,
): Period {
  const d = parseIso(date);
  if (periodicity === "MONTHLY") {
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    return { start: toIso(start), end: toIso(end) };
  }
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
  const start = new Date(d.getTime() - offset * 86_400_000);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  return { start: toIso(start), end: toIso(end) };
}

/** The period before `period`. */
export function previousPeriod(
  period: Period,
  periodicity: Periodicity,
): Period {
  const dayBefore = new Date(parseIso(period.start).getTime() - 86_400_000);
  return periodContaining(toIso(dayBefore), periodicity);
}

/** The period after `period`. */
export function nextPeriod(period: Period, periodicity: Periodicity): Period {
  const dayAfter = new Date(parseIso(period.end).getTime() + 86_400_000);
  return periodContaining(toIso(dayAfter), periodicity);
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

/** "Dec 2026" or "Week of 07 Dec 2026". */
export function periodLabel(period: Period, periodicity: Periodicity): string {
  const d = parseIso(period.start);
  const month = MONTHS[d.getUTCMonth()];
  if (periodicity === "MONTHLY") return `${month} ${d.getUTCFullYear()}`;
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `Week of ${day} ${month} ${d.getUTCFullYear()}`;
}

/**
 * Whether a period may be worked under an assignment: it must start on or
 * after the assignment's start, not after its end, and not in the future.
 */
export function isPeriodWithinAssignment(
  period: Period,
  assignment: { startDate: string; endDate: string | null },
  today: string,
): boolean {
  if (period.end < assignment.startDate) return false;
  if (assignment.endDate && period.start > assignment.endDate) return false;
  return period.start <= today;
}

// ─── Entries ────────────────────────────────────────────────────────────────

export type EntryStatus = "SATISFACTORY" | "EXCEPTION" | "SERIOUS_IRREGULARITY";

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
  SATISFACTORY: "Satisfactory",
  EXCEPTION: "Exception",
  SERIOUS_IRREGULARITY: "Serious irregularity",
};

export const MIN_EXCEPTION_REMARKS = 10;
export const MAX_AMOUNT = 9_999_999_999_999.99; // Decimal(15, 2)

export type EntryValidation = { ok: true } | { ok: false; error: string };

/**
 * SDD p.60: quick status marking, with mandatory detail for observations.
 * A satisfactory mark needs nothing else; an exception or serious
 * irregularity needs remarks. Amount is optional and never negative.
 */
export function validateEntry(input: {
  status: EntryStatus;
  remarks: string | null;
  amount: number | null;
}): EntryValidation {
  const remarks = (input.remarks ?? "").trim();
  if (input.status !== "SATISFACTORY" && remarks.length < MIN_EXCEPTION_REMARKS)
    return {
      ok: false,
      error: `Remarks of at least ${MIN_EXCEPTION_REMARKS} characters are required for an exception`,
    };
  if (input.amount !== null) {
    if (!Number.isFinite(input.amount) || input.amount < 0)
      return { ok: false, error: "Amount must be zero or more" };
    if (input.amount > MAX_AMOUNT)
      return { ok: false, error: "Amount is too large" };
    if (Math.abs(Math.round(input.amount * 100) - input.amount * 100) > 1e-6)
      return { ok: false, error: "Amount may carry at most two decimals" };
  }
  return { ok: true };
}

/**
 * Whether an entry may still change. A submitted period is closed; an
 * escalated serious irregularity is fixed so the record the CAE was told
 * about cannot be quietly downgraded afterwards.
 */
export function canChangeEntry(input: {
  periodStatus: "OPEN" | "SUBMITTED";
  escalated: boolean;
}): EntryValidation {
  if (input.periodStatus !== "OPEN")
    return { ok: false, error: "This period has been submitted" };
  if (input.escalated)
    return {
      ok: false,
      error: "An escalated serious irregularity cannot be changed",
    };
  return { ok: true };
}

/** Escalate exactly once: on the save that first marks it serious. */
export function shouldEscalate(input: {
  nextStatus: EntryStatus;
  alreadyEscalated: boolean;
}): boolean {
  return input.nextStatus === "SERIOUS_IRREGULARITY" && !input.alreadyEscalated;
}

/** Active CAE and audit-manager users: the HO/IAD management to notify. */
export function escalationRecipients(
  users: { id: string; roles: readonly string[]; status: string }[],
  excludeUserId?: string,
): string[] {
  return users
    .filter(
      (u) =>
        u.status === "ACTIVE" &&
        u.id !== excludeUserId &&
        (u.roles.includes("CAE") || u.roles.includes("AUDIT_MANAGER")),
    )
    .map((u) => u.id);
}

// ─── Monthly summary ────────────────────────────────────────────────────────

export interface SummaryEntry {
  /** Branch or HO function the entry belongs to. */
  entityKey: string;
  entityLabel: string;
  scopeArea: string;
  status: EntryStatus;
  amount: number | null;
  linkedToRbia: boolean;
}

export interface EntitySummary {
  entityKey: string;
  entityLabel: string;
  checked: number;
  satisfactory: number;
  exceptions: number;
  serious: number;
  /** Rupees, summed in paise so the total never drifts. */
  amountInvolved: number;
  linkedToRbia: number;
  byArea: { scopeArea: string; exceptions: number; serious: number }[];
}

/** Per-branch (or HO function) roll-up for the monthly report. */
export function summarizeEntries(entries: SummaryEntry[]): EntitySummary[] {
  const byEntity = new Map<
    string,
    EntitySummary & {
      paise: number;
      areas: Map<string, { exceptions: number; serious: number }>;
    }
  >();
  for (const e of entries) {
    let s = byEntity.get(e.entityKey);
    if (!s) {
      s = {
        entityKey: e.entityKey,
        entityLabel: e.entityLabel,
        checked: 0,
        satisfactory: 0,
        exceptions: 0,
        serious: 0,
        amountInvolved: 0,
        linkedToRbia: 0,
        byArea: [],
        paise: 0,
        areas: new Map(),
      };
      byEntity.set(e.entityKey, s);
    }
    s.checked++;
    if (e.status === "SATISFACTORY") {
      s.satisfactory++;
      continue;
    }
    const area = s.areas.get(e.scopeArea) ?? { exceptions: 0, serious: 0 };
    if (e.status === "EXCEPTION") {
      s.exceptions++;
      area.exceptions++;
    } else {
      s.serious++;
      area.serious++;
    }
    s.areas.set(e.scopeArea, area);
    if (e.amount !== null) s.paise += Math.round(e.amount * 100);
    if (e.linkedToRbia) s.linkedToRbia++;
  }
  return [...byEntity.values()]
    .map(({ paise, areas, ...rest }) => ({
      ...rest,
      amountInvolved: paise / 100,
      byArea: [...areas.entries()]
        .map(([scopeArea, c]) => ({ scopeArea, ...c }))
        .sort((a, b) => a.scopeArea.localeCompare(b.scopeArea)),
    }))
    .sort(
      (a, b) =>
        b.serious - a.serious ||
        b.exceptions - a.exceptions ||
        a.entityLabel.localeCompare(b.entityLabel),
    );
}

/**
 * Checkpoints that are exceptions in each of the last `minRun` periods
 * (SDD p.60: persistent concurrent issues feed RAM scoring and RBIA
 * coverage). `periods` is oldest first; each lists its exception keys.
 */
export function persistentExceptions(
  periods: { start: string; exceptionKeys: readonly string[] }[],
  minRun = 2,
): string[] {
  if (minRun < 1 || periods.length < minRun) return [];
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const recent = sorted.slice(-minRun).map((p) => new Set(p.exceptionKeys));
  return [...recent[0]].filter((key) => recent.every((s) => s.has(key))).sort();
}
