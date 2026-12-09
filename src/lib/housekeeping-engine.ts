/**
 * Housekeeping risk metrics (SDD p65): catalogue, threshold-based RAG
 * status, branch × metric summary, and CSV parsing.
 *
 * Pure: takes values, returns values. No Prisma, no clock.
 *
 * Each metric is read on up to three measures, stored on HousekeepingMetric
 * as: COUNT → entriesCount, AMOUNT → closingBalance, AGE_DAYS → agingDays.
 * A measure at or above its amber threshold is AMBER, at or above red is RED.
 * A RED age escalates (SDD: "oldest entry age triggers escalation").
 *
 * Default thresholds are starting points for a mid-sized UCB, not RBI
 * figures; each bank overrides them per metric and measure
 * (HousekeepingThreshold).
 */

export type HousekeepingMeasure = "COUNT" | "AMOUNT" | "AGE_DAYS";
export type Rag = "GREEN" | "AMBER" | "RED";

export const HOUSEKEEPING_MEASURES: readonly HousekeepingMeasure[] = [
  "COUNT",
  "AMOUNT",
  "AGE_DAYS",
];

export const HOUSEKEEPING_METRIC_TYPES = [
  "BOOKS_BALANCING",
  "INTER_BRANCH",
  "INTER_BANK",
  "GL_RECON",
  "SUSPENSE",
  "SUNDRY",
  "CLEARING",
  "OFF_BS_REGISTER",
  "DORMANT_ACCOUNTS",
  "KYC_PENDING",
] as const;

export type HousekeepingMetricType = (typeof HOUSEKEEPING_METRIC_TYPES)[number];

export interface Threshold {
  amber: number;
  red: number;
}

export interface MeasureDefinition {
  measure: HousekeepingMeasure;
  /** What the number means for this metric, e.g. "Oldest entry (days)". */
  label: string;
  default: Threshold;
}

export interface MetricDefinition {
  type: HousekeepingMetricType;
  label: string;
  description: string;
  /** SDD "Source" column. */
  source: string;
  measures: MeasureDefinition[];
}

export const HOUSEKEEPING_METRICS: readonly MetricDefinition[] = [
  {
    type: "BOOKS_BALANCING",
    label: "Balancing of books",
    description:
      "Subsidiary ledgers not tallied with the general ledger, and days since the books were last fully balanced.",
    source: "Branch returns / audit verification",
    measures: [
      {
        measure: "COUNT",
        label: "Ledgers not tallied",
        default: { amber: 1, red: 3 },
      },
      {
        measure: "AGE_DAYS",
        label: "Days since last balanced",
        default: { amber: 30, red: 90 },
      },
    ],
  },
  {
    type: "INTER_BRANCH",
    label: "Inter-branch unreconciled entries",
    description:
      "Unreconciled inter-branch (HO/branch) entries: count, amount and oldest entry age.",
    source: "CBS reconciliation data / audit verification",
    measures: [
      { measure: "COUNT", label: "Entries", default: { amber: 10, red: 50 } },
      {
        measure: "AMOUNT",
        label: "Amount (₹)",
        default: { amber: 100000, red: 1000000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Oldest entry (days)",
        default: { amber: 30, red: 90 },
      },
    ],
  },
  {
    type: "INTER_BANK",
    label: "Inter-bank unreconciled entries",
    description:
      "Unreconciled entries in accounts with other banks; aged items are flagged to the ACB.",
    source: "Treasury / accounts reconciliation",
    measures: [
      { measure: "COUNT", label: "Entries", default: { amber: 5, red: 25 } },
      {
        measure: "AMOUNT",
        label: "Amount (₹)",
        default: { amber: 100000, red: 1000000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Oldest entry (days)",
        default: { amber: 30, red: 90 },
      },
    ],
  },
  {
    type: "GL_RECON",
    label: "Other unreconciled entries",
    description:
      "Unreconciled office and GL accounts not covered above (ATM, drafts payable, clearing adjustment).",
    source: "GL data / audit verification",
    measures: [
      { measure: "COUNT", label: "Entries", default: { amber: 10, red: 50 } },
      {
        measure: "AMOUNT",
        label: "Amount (₹)",
        default: { amber: 100000, red: 1000000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Oldest entry (days)",
        default: { amber: 30, red: 90 },
      },
    ],
  },
  {
    type: "SUSPENSE",
    label: "Suspense balance and age",
    description:
      "Outstanding suspense account entries; large or aged balances raise operational risk.",
    source: "GL data / audit verification",
    measures: [
      { measure: "COUNT", label: "Entries", default: { amber: 10, red: 50 } },
      {
        measure: "AMOUNT",
        label: "Balance (₹)",
        default: { amber: 100000, red: 1000000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Oldest entry (days)",
        default: { amber: 30, red: 90 },
      },
    ],
  },
  {
    type: "SUNDRY",
    label: "Sundry balance and age",
    description: "Sundry deposits and sundry creditors awaiting adjustment.",
    source: "GL data / audit verification",
    measures: [
      { measure: "COUNT", label: "Entries", default: { amber: 25, red: 100 } },
      {
        measure: "AMOUNT",
        label: "Balance (₹)",
        default: { amber: 500000, red: 2500000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Oldest entry (days)",
        default: { amber: 90, red: 365 },
      },
    ],
  },
  {
    type: "CLEARING",
    label: "Clearing differences",
    description:
      "Clearing differences outstanding and the days taken to resolve the oldest.",
    source: "Clearing department data",
    measures: [
      {
        measure: "COUNT",
        label: "Differences",
        default: { amber: 3, red: 10 },
      },
      {
        measure: "AMOUNT",
        label: "Amount (₹)",
        default: { amber: 50000, red: 500000 },
      },
      {
        measure: "AGE_DAYS",
        label: "Resolution time (days)",
        default: { amber: 3, red: 7 },
      },
    ],
  },
  {
    type: "OFF_BS_REGISTER",
    label: "Off-balance-sheet register completeness",
    description:
      "LC/BG register entries found incomplete or missing; an incomplete register is a control deficiency.",
    source: "Concurrent audit / RBIA checks",
    measures: [
      {
        measure: "COUNT",
        label: "Incomplete entries",
        default: { amber: 1, red: 5 },
      },
    ],
  },
  {
    type: "DORMANT_ACCOUNTS",
    label: "Dormant accounts pending review",
    description:
      "Inoperative and dormant accounts with activity or reactivation not yet reviewed.",
    source: "CBS exception report / audit verification",
    measures: [
      { measure: "COUNT", label: "Accounts", default: { amber: 50, red: 200 } },
      {
        measure: "AMOUNT",
        label: "Balance (₹)",
        default: { amber: 1000000, red: 5000000 },
      },
    ],
  },
  {
    type: "KYC_PENDING",
    label: "KYC updation pending",
    description: "Accounts whose periodic KYC updation is overdue.",
    source: "CBS KYC report / audit verification",
    measures: [
      { measure: "COUNT", label: "Accounts", default: { amber: 50, red: 250 } },
      {
        measure: "AGE_DAYS",
        label: "Oldest overdue (days)",
        default: { amber: 90, red: 365 },
      },
    ],
  },
];

const METRIC_BY_TYPE = new Map(HOUSEKEEPING_METRICS.map((m) => [m.type, m]));

export function isHousekeepingMetricType(
  value: string,
): value is HousekeepingMetricType {
  return METRIC_BY_TYPE.has(value as HousekeepingMetricType);
}

export function isHousekeepingMeasure(
  value: string,
): value is HousekeepingMeasure {
  return (HOUSEKEEPING_MEASURES as readonly string[]).includes(value);
}

export function getMetricDefinition(
  type: HousekeepingMetricType,
): MetricDefinition {
  const def = METRIC_BY_TYPE.get(type);
  if (!def) throw new Error(`Unknown housekeeping metric: ${type}`);
  return def;
}

export function metricHasMeasure(
  type: HousekeepingMetricType,
  measure: HousekeepingMeasure,
): boolean {
  return getMetricDefinition(type).measures.some((m) => m.measure === measure);
}

// ─── Thresholds ────────────────────────────────────────────────────────────

export type ThresholdTable = Record<
  HousekeepingMetricType,
  Partial<Record<HousekeepingMeasure, Threshold>>
>;

export interface ThresholdOverride {
  metricType: string;
  measure: string;
  amber: number;
  red: number;
}

export function defaultThresholds(): ThresholdTable {
  const table = {} as ThresholdTable;
  for (const def of HOUSEKEEPING_METRICS) {
    table[def.type] = {};
    for (const m of def.measures) table[def.type][m.measure] = { ...m.default };
  }
  return table;
}

/** Defaults with the bank's overrides laid on top. Unknown or invalid overrides are skipped. */
export function resolveThresholds(
  overrides: readonly ThresholdOverride[],
): ThresholdTable {
  const table = defaultThresholds();
  for (const o of overrides) {
    if (!isHousekeepingMetricType(o.metricType)) continue;
    if (!isHousekeepingMeasure(o.measure)) continue;
    if (!metricHasMeasure(o.metricType, o.measure)) continue;
    if (validateThreshold(o.amber, o.red) !== null) continue;
    table[o.metricType][o.measure] = { amber: o.amber, red: o.red };
  }
  return table;
}

/** Null when valid, else the reason. */
export function validateThreshold(amber: number, red: number): string | null {
  if (!Number.isFinite(amber) || !Number.isFinite(red)) {
    return "Thresholds must be numbers.";
  }
  if (amber < 0 || red < 0) return "Thresholds cannot be negative.";
  if (amber > red) return "The amber threshold cannot be above the red one.";
  return null;
}

// ─── RAG ───────────────────────────────────────────────────────────────────

const RAG_ORDER: Record<Rag, number> = { GREEN: 0, AMBER: 1, RED: 2 };

export function ragFor(
  value: number | null | undefined,
  threshold: Threshold | undefined,
): Rag | null {
  if (value == null || !Number.isFinite(value) || !threshold) return null;
  if (value >= threshold.red) return "RED";
  if (value >= threshold.amber) return "AMBER";
  return "GREEN";
}

export function worstRag(
  rags: readonly (Rag | null | undefined)[],
): Rag | null {
  let worst: Rag | null = null;
  for (const r of rags) {
    if (!r) continue;
    if (worst === null || RAG_ORDER[r] > RAG_ORDER[worst]) worst = r;
  }
  return worst;
}

export interface MetricReading {
  branchId: string;
  metricType: HousekeepingMetricType;
  /** "YYYY-MM" */
  period: string;
  count: number | null;
  amount: number | null;
  ageDays: number | null;
}

export interface EvaluatedMeasure {
  measure: HousekeepingMeasure;
  label: string;
  value: number | null;
  threshold: Threshold | undefined;
  rag: Rag | null;
}

export interface EvaluatedReading {
  reading: MetricReading;
  measures: EvaluatedMeasure[];
  rag: Rag | null;
  /** RED on the age measure: the oldest entry is past the red line. */
  escalate: boolean;
}

function measureValue(
  reading: MetricReading,
  measure: HousekeepingMeasure,
): number | null {
  if (measure === "COUNT") return reading.count;
  if (measure === "AMOUNT") return reading.amount;
  return reading.ageDays;
}

export function evaluateReading(
  reading: MetricReading,
  thresholds: ThresholdTable,
): EvaluatedReading {
  const def = getMetricDefinition(reading.metricType);
  const measures = def.measures.map((m) => {
    const value = measureValue(reading, m.measure);
    const threshold = thresholds[reading.metricType]?.[m.measure];
    return {
      measure: m.measure,
      label: m.label,
      value,
      threshold,
      rag: ragFor(value, threshold),
    };
  });
  const age = measures.find((m) => m.measure === "AGE_DAYS");
  return {
    reading,
    measures,
    rag: worstRag(measures.map((m) => m.rag)),
    escalate: age?.rag === "RED",
  };
}

// ─── Branch × metric summary ───────────────────────────────────────────────

export interface BranchRef {
  id: string;
  code: string;
  name: string;
}

export interface BranchHousekeepingRow {
  branch: BranchRef;
  cells: Partial<Record<HousekeepingMetricType, EvaluatedReading>>;
  rag: Rag | null;
  redCount: number;
  amberCount: number;
  escalations: HousekeepingMetricType[];
}

export interface MetricTotals {
  metricType: HousekeepingMetricType;
  red: number;
  amber: number;
  green: number;
  missing: number;
}

export interface HousekeepingSummary {
  period: string;
  rows: BranchHousekeepingRow[];
  totals: MetricTotals[];
  branchesByRag: Record<Rag | "NONE", number>;
  /** Share of branches with any reading that are GREEN overall, 0–100; null when none reported. */
  healthPercent: number | null;
}

/**
 * Summarise one period. Readings for other periods are ignored. Rows are
 * ordered worst first (RED, then AMBER, then most red cells), then by code.
 */
export function summariseHousekeeping(
  period: string,
  branches: readonly BranchRef[],
  readings: readonly MetricReading[],
  thresholds: ThresholdTable,
): HousekeepingSummary {
  const byBranch = new Map<string, MetricReading[]>();
  for (const r of readings) {
    if (r.period !== period) continue;
    const list = byBranch.get(r.branchId) ?? [];
    list.push(r);
    byBranch.set(r.branchId, list);
  }

  const rows: BranchHousekeepingRow[] = branches.map((branch) => {
    const cells: BranchHousekeepingRow["cells"] = {};
    for (const r of byBranch.get(branch.id) ?? []) {
      cells[r.metricType] = evaluateReading(r, thresholds);
    }
    const evaluated = Object.values(cells) as EvaluatedReading[];
    return {
      branch,
      cells,
      rag: worstRag(evaluated.map((e) => e.rag)),
      redCount: evaluated.filter((e) => e.rag === "RED").length,
      amberCount: evaluated.filter((e) => e.rag === "AMBER").length,
      escalations: evaluated
        .filter((e) => e.escalate)
        .map((e) => e.reading.metricType),
    };
  });

  const rank = (r: Rag | null) => (r ? RAG_ORDER[r] : -1);
  rows.sort(
    (a, b) =>
      rank(b.rag) - rank(a.rag) ||
      b.redCount - a.redCount ||
      b.amberCount - a.amberCount ||
      a.branch.code.localeCompare(b.branch.code),
  );

  const totals: MetricTotals[] = HOUSEKEEPING_METRICS.map((def) => {
    const t: MetricTotals = {
      metricType: def.type,
      red: 0,
      amber: 0,
      green: 0,
      missing: 0,
    };
    for (const row of rows) {
      const rag = row.cells[def.type]?.rag;
      if (rag === "RED") t.red++;
      else if (rag === "AMBER") t.amber++;
      else if (rag === "GREEN") t.green++;
      else t.missing++;
    }
    return t;
  });

  const branchesByRag = { GREEN: 0, AMBER: 0, RED: 0, NONE: 0 };
  for (const row of rows) branchesByRag[row.rag ?? "NONE"]++;
  const reported = rows.length - branchesByRag.NONE;

  return {
    period,
    rows,
    totals,
    branchesByRag,
    healthPercent:
      reported === 0
        ? null
        : Math.round((branchesByRag.GREEN / reported) * 1000) / 10,
  };
}

// ─── Periods ───────────────────────────────────────────────────────────────

const MONTH_PERIOD = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = [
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

export function isMonthPeriod(value: string): boolean {
  return MONTH_PERIOD.test(value);
}

/** "2026-11" → "Nov 2026" */
export function monthPeriodLabel(period: string): string {
  const m = MONTH_PERIOD.exec(period);
  if (!m) return period;
  return `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`;
}

/** The month before, "2026-01" → "2025-12". */
export function previousMonthPeriod(period: string): string {
  const m = MONTH_PERIOD.exec(period);
  if (!m) throw new Error(`Not a month period: ${period}`);
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month === 0) {
    month = 12;
    year--;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

// ─── Input validation ──────────────────────────────────────────────────────

export interface ReadingInput {
  metricType: string;
  period: string;
  count?: number | null;
  amount?: number | null;
  ageDays?: number | null;
}

/** Null when valid, else the reason. Measures the metric does not use must be empty. */
export function validateReadingInput(input: ReadingInput): string | null {
  if (!isHousekeepingMetricType(input.metricType)) {
    return `Unknown metric "${input.metricType}".`;
  }
  if (!isMonthPeriod(input.period)) {
    return `Period "${input.period}" must be a month as YYYY-MM.`;
  }
  const values: [HousekeepingMeasure, number | null | undefined][] = [
    ["COUNT", input.count],
    ["AMOUNT", input.amount],
    ["AGE_DAYS", input.ageDays],
  ];
  let any = false;
  for (const [measure, value] of values) {
    if (value == null) continue;
    if (!metricHasMeasure(input.metricType, measure)) {
      return `${getMetricDefinition(input.metricType).label} does not record ${measureName(measure)}.`;
    }
    if (!Number.isFinite(value) || value < 0) {
      return `${measureName(measure)} must be zero or more.`;
    }
    if (measure !== "AMOUNT" && !Number.isInteger(value)) {
      return `${measureName(measure)} must be a whole number.`;
    }
    any = true;
  }
  if (!any) return "Enter at least one value.";
  return null;
}

function measureName(measure: HousekeepingMeasure): string {
  if (measure === "COUNT") return "Count";
  if (measure === "AMOUNT") return "Amount";
  return "Age in days";
}

// ─── CSV ───────────────────────────────────────────────────────────────────

export const HOUSEKEEPING_CSV_HEADER = [
  "branch_code",
  "period",
  "metric",
  "count",
  "amount",
  "age_days",
  "remarks",
] as const;

export const HOUSEKEEPING_CSV_MAX_ROWS = 5000;

export interface ParsedCsvRow {
  line: number;
  branchCode: string;
  metricType: HousekeepingMetricType;
  period: string;
  count: number | null;
  amount: number | null;
  ageDays: number | null;
  remarks: string | null;
}

export interface CsvParseResult {
  rows: ParsedCsvRow[];
  errors: { line: number; message: string }[];
}

/** Split one CSV line, honouring double quotes and "" escapes. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      out.push(field);
      field = "";
    } else {
      field += c;
    }
  }
  out.push(field);
  return out.map((f) => f.trim());
}

function parseNumberCell(raw: string | undefined): number | null | "invalid" {
  if (raw == null) return null;
  const cleaned = raw.replace(/[,₹\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : "invalid";
}

/**
 * Parse a housekeeping CSV. The header row is required and names columns
 * (any order; branch_code, period and metric are required, the rest
 * optional). Each data row is validated; bad rows are reported by line and
 * skipped, never half-imported. Duplicate branch/period/metric rows keep the
 * last one and report the earlier line.
 */
export function parseHousekeepingCsv(
  text: string,
  knownBranchCodes: ReadonlySet<string>,
): CsvParseResult {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const errors: CsvParseResult["errors"] = [];
  const headerIndex = lines.findIndex((l) => l.trim() !== "");
  if (headerIndex === -1) {
    return { rows: [], errors: [{ line: 1, message: "The file is empty." }] };
  }
  const header = splitCsvLine(lines[headerIndex]).map((h) =>
    h.toLowerCase().replace(/\s+/g, "_"),
  );
  const col = (name: string) => header.indexOf(name);
  for (const required of ["branch_code", "period", "metric"]) {
    if (col(required) === -1) {
      errors.push({
        line: headerIndex + 1,
        message: `Missing column "${required}". Expected: ${HOUSEKEEPING_CSV_HEADER.join(",")}`,
      });
    }
  }
  if (errors.length > 0) return { rows: [], errors };

  const byKey = new Map<string, ParsedCsvRow>();
  let dataRows = 0;
  for (let i = headerIndex + 1; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    const lineNo = i + 1;
    dataRows++;
    if (dataRows > HOUSEKEEPING_CSV_MAX_ROWS) {
      errors.push({
        line: lineNo,
        message: `More than ${HOUSEKEEPING_CSV_MAX_ROWS} rows; split the file.`,
      });
      break;
    }
    const cells = splitCsvLine(lines[i]);
    const get = (name: string) => {
      const idx = col(name);
      return idx === -1 ? undefined : cells[idx];
    };
    const branchCode = get("branch_code") ?? "";
    const period = get("period") ?? "";
    const metric = (get("metric") ?? "").toUpperCase();
    if (!knownBranchCodes.has(branchCode)) {
      errors.push({
        line: lineNo,
        message: `Unknown branch code "${branchCode}".`,
      });
      continue;
    }
    const count = parseNumberCell(get("count"));
    const amount = parseNumberCell(get("amount"));
    const ageDays = parseNumberCell(get("age_days"));
    if (count === "invalid" || amount === "invalid" || ageDays === "invalid") {
      errors.push({ line: lineNo, message: "A value is not a number." });
      continue;
    }
    const problem = validateReadingInput({
      metricType: metric,
      period,
      count,
      amount,
      ageDays,
    });
    if (problem) {
      errors.push({ line: lineNo, message: problem });
      continue;
    }
    const key = `${branchCode}|${period}|${metric}`;
    const earlier = byKey.get(key);
    if (earlier) {
      errors.push({
        line: earlier.line,
        message: `Superseded by line ${lineNo} (same branch, period and metric).`,
      });
    }
    const remarks = get("remarks");
    byKey.set(key, {
      line: lineNo,
      branchCode,
      metricType: metric as HousekeepingMetricType,
      period,
      count,
      amount,
      ageDays,
      remarks: remarks ? remarks.slice(0, 2000) : null,
    });
  }

  return {
    rows: [...byKey.values()].sort((a, b) => a.line - b.line),
    errors: errors.sort((a, b) => a.line - b.line),
  };
}
