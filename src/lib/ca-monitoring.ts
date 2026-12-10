/**
 * Continuous monitoring arithmetic (SDD M10 "coverage metrics", "early
 * warning lists of branches breaching thresholds"). Pure: no Prisma, no clock.
 *
 * Definitions:
 * - Population coverage % = rows tested ÷ rows ingested, over the latest
 *   upload of each domain at the latest run. A row counts as tested when at
 *   least one active rule for its domain was evaluated over it.
 * - Domain coverage % = domains with a current upload and at least one active
 *   rule ÷ all six domains.
 * - Branch coverage % = branches appearing in tested rows ÷ the bank's
 *   branches.
 */
import { CA_DOMAINS, type CaDomain } from "./ca-data-schemas";

/** Percentage rounded to one decimal; null when there is nothing to divide by. */
export function coveragePct(
  numerator: number,
  denominator: number,
): number | null {
  if (denominator <= 0) return null;
  return (
    Math.round((Math.min(numerator, denominator) / denominator) * 1000) / 10
  );
}

export interface DomainCoverageInput {
  domain: CaDomain;
  /** Valid rows in the domain's latest upload; 0 when there is none. */
  rows: number;
  hasUpload: boolean;
  activeRules: number;
}

export interface CoverageSummary {
  rowsIngested: number;
  rowsTested: number;
  populationPct: number | null;
  domainsCovered: number;
  domainPct: number | null;
  perDomain: (DomainCoverageInput & { tested: boolean })[];
}

export function computeCoverage(
  inputs: DomainCoverageInput[],
): CoverageSummary {
  const byDomain = new Map(inputs.map((i) => [i.domain, i]));
  const perDomain = CA_DOMAINS.map((domain) => {
    const i = byDomain.get(domain) ?? {
      domain,
      rows: 0,
      hasUpload: false,
      activeRules: 0,
    };
    return { ...i, tested: i.hasUpload && i.activeRules > 0 };
  });
  const rowsIngested = perDomain.reduce((s, d) => s + d.rows, 0);
  const rowsTested = perDomain.reduce((s, d) => s + (d.tested ? d.rows : 0), 0);
  const domainsCovered = perDomain.filter((d) => d.tested).length;
  return {
    rowsIngested,
    rowsTested,
    populationPct: coveragePct(rowsTested, rowsIngested),
    domainsCovered,
    domainPct: coveragePct(domainsCovered, CA_DOMAINS.length),
    perDomain,
  };
}

// ─── Trend ───────────────────────────────────────────────────────────────────

export type MonitoringSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface WeekBucket {
  /** Monday of the week, "YYYY-MM-DD" (UTC). */
  weekStart: string;
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  CRITICAL: number;
  total: number;
}

const DAY_MS = 86_400_000;

function utcDay(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function toYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Monday on or before the given day. */
export function weekStartOf(ymd: string): string {
  const ms = utcDay(ymd);
  const dow = new Date(ms).getUTCDay(); // 0 Sun … 6 Sat
  const back = (dow + 6) % 7;
  return toYmd(ms - back * DAY_MS);
}

/**
 * Count exceptions per week by severity for the `weeks` weeks ending with
 * the week containing `today` (passed in; this module has no clock).
 */
export function weeklyTrend(
  items: { detectedOn: string; severity: MonitoringSeverity }[],
  today: string,
  weeks: number,
): WeekBucket[] {
  const lastStart = utcDay(weekStartOf(today));
  const buckets: WeekBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    buckets.push({
      weekStart: toYmd(lastStart - i * 7 * DAY_MS),
      LOW: 0,
      MEDIUM: 0,
      HIGH: 0,
      CRITICAL: 0,
      total: 0,
    });
  }
  const index = new Map(buckets.map((b, i) => [b.weekStart, i]));
  for (const item of items) {
    const i = index.get(weekStartOf(item.detectedOn.slice(0, 10)));
    if (i === undefined) continue;
    buckets[i][item.severity]++;
    buckets[i].total++;
  }
  return buckets;
}

// ─── Early warning ───────────────────────────────────────────────────────────

export interface BranchExceptionCount {
  branchCode: string;
  open: number;
  openHighOrCritical: number;
}

/**
 * Branches whose open High/Critical exceptions reach the threshold, worst
 * first. Ties order by total open, then branch code.
 */
export function branchesBreaching(
  counts: BranchExceptionCount[],
  threshold: number,
): BranchExceptionCount[] {
  return counts
    .filter((c) => c.openHighOrCritical >= threshold)
    .sort(
      (a, b) =>
        b.openHighOrCritical - a.openHighOrCritical ||
        b.open - a.open ||
        a.branchCode.localeCompare(b.branchCode),
    );
}
