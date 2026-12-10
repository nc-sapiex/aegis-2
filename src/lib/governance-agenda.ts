/**
 * ACB agenda pack — pure assembly (SDD p67, "ACB Agenda Builder").
 *
 * The DAL (src/data-access/governance-agenda.ts) reads live data and turns
 * each source into an AgendaSection; this module orders, numbers and
 * summarises them. No Prisma, no clock.
 *
 * Extension points: sections whose data another module supplies
 * (IRAC deviations from M16, regulatory observations from M19, serious
 * irregularity escalations from M15, open high-severity data exceptions from
 * M10) are listed in EXTERNAL_SECTION_KEYS. Until
 * that module registers a provider (see AGENDA_SECTION_PROVIDERS in the DAL),
 * the pack carries a "not connected" section in its place so the gap is
 * visible to the committee rather than silently missing.
 */

export const AGENDA_SECTION_ORDER = [
  "serious_irregularities",
  "frauds",
  "concurrent_escalations",
  "compliance_status",
  "regulatory_observations",
  "overdue_items",
  "irac_deviations",
  "data_exceptions",
  "audit_plan_progress",
  "rbia_ratings",
  "board_calendar",
  "policy_reviews",
] as const;
export type AgendaSectionKey = (typeof AGENDA_SECTION_ORDER)[number];

/** Sections another SDD module supplies. */
export const EXTERNAL_SECTION_KEYS = {
  irac_deviations: "IRAC & provisioning (M16)",
  regulatory_observations: "Regulatory hub (M19)",
  concurrent_escalations: "Concurrent audit (M15)",
  data_exceptions: "Continuous auditing (M10)",
} as const satisfies Partial<Record<AgendaSectionKey, string>>;
export type ExternalSectionKey = keyof typeof EXTERNAL_SECTION_KEYS;

export type AgendaSectionStatus = "ready" | "empty" | "not_connected";

export interface AgendaFigure {
  label: string;
  value: string | number;
}

export interface AgendaSection {
  key: AgendaSectionKey;
  title: string;
  /** Where the data comes from, printed under the section title. */
  source: string;
  status: AgendaSectionStatus;
  figures: AgendaFigure[];
  columns: string[];
  rows: (string | number)[][];
  note?: string;
}

export interface NumberedAgendaSection extends AgendaSection {
  number: number;
}

export interface AgendaPack {
  title: string;
  committeeName: string;
  periodLabel: string;
  meetingDate: string | null;
  generatedAt: string;
  generatedBy: string;
  sections: NumberedAgendaSection[];
  /** Section titles with nothing to report or no data source yet. */
  gaps: string[];
}

/** Placeholder for a section whose source module is not connected. */
export function notConnectedSection(
  key: ExternalSectionKey,
  title: string,
): AgendaSection {
  return {
    key,
    title,
    source: EXTERNAL_SECTION_KEYS[key],
    status: "not_connected",
    figures: [],
    columns: [],
    rows: [],
    note: `Supplied by ${EXTERNAL_SECTION_KEYS[key]} when that module is enabled for the bank.`,
  };
}

/** A section built from rows; status follows from whether there are rows. */
export function section(
  input: Omit<AgendaSection, "status"> & { status?: AgendaSectionStatus },
): AgendaSection {
  return {
    ...input,
    status: input.status ?? (input.rows.length > 0 ? "ready" : "empty"),
  };
}

/**
 * Order sections by AGENDA_SECTION_ORDER, keep the first of any duplicate
 * key, number them 1..n and list the gaps.
 */
export function assembleAgendaPack(input: {
  title: string;
  committeeName: string;
  periodLabel: string;
  meetingDate: string | null;
  generatedAt: string;
  generatedBy: string;
  sections: AgendaSection[];
}): AgendaPack {
  const seen = new Set<AgendaSectionKey>();
  const ordered = [...input.sections]
    .filter((s) => {
      if (seen.has(s.key)) return false;
      seen.add(s.key);
      return true;
    })
    .sort(
      (a, b) =>
        AGENDA_SECTION_ORDER.indexOf(a.key) -
        AGENDA_SECTION_ORDER.indexOf(b.key),
    );
  return {
    title: input.title,
    committeeName: input.committeeName,
    periodLabel: input.periodLabel,
    meetingDate: input.meetingDate,
    generatedAt: input.generatedAt,
    generatedBy: input.generatedBy,
    sections: ordered.map((s, i) => ({ ...s, number: i + 1 })),
    gaps: ordered.filter((s) => s.status !== "ready").map((s) => s.title),
  };
}

export const AGEING_BUCKETS = ["0–30", "31–90", "91–180", "Over 180"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

export function ageingBucket(days: number): AgeingBucket {
  if (days <= 30) return "0–30";
  if (days <= 90) return "31–90";
  if (days <= 180) return "91–180";
  return "Over 180";
}

/** Counts per ageing bucket, every bucket present. */
export function ageingProfile(days: number[]): Record<AgeingBucket, number> {
  const out = Object.fromEntries(AGEING_BUCKETS.map((b) => [b, 0])) as Record<
    AgeingBucket,
    number
  >;
  for (const n of days) out[ageingBucket(n)]++;
  return out;
}

export const RATING_BANDS = [
  "VERY_GOOD",
  "GOOD",
  "SATISFACTORY",
  "MODERATE",
  "POOR",
] as const;

/** Rating band counts in canonical order; unknown bands are counted under their own name. */
export function ratingDistribution(bands: string[]): AgendaFigure[] {
  const counts = new Map<string, number>();
  for (const b of bands) counts.set(b, (counts.get(b) ?? 0) + 1);
  const known: string[] = [...RATING_BANDS];
  const extra = [...counts.keys()].filter((b) => !known.includes(b)).sort();
  return [...known, ...extra].map((b) => ({
    label: humanize(b),
    value: counts.get(b) ?? 0,
  }));
}

/** "BRANCH_RESPONSE_DUE" → "Branch response due". */
export function humanize(code: string): string {
  const s = code.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Share as a whole percentage, 0 when there is no denominator. */
export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

const MONTH_ABBR = [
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
const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * "12 Sep 2026" (DESIGN.md date format) in India time; "" for null.
 * Built by hand: ICU's en-GB month abbreviations vary by Node version
 * ("Sep" vs "Sept").
 */
export function formatDay(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCDate()} ${MONTH_ABBR[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}
