/**
 * Risk Management MIS for RMC / Board (SDD p70): metric catalogue, limit
 * checks with RAG status, and quarter arithmetic for trend charts.
 *
 * Pure: takes values, returns values. No Prisma, no clock.
 *
 * Inputs are entered quarterly (RegulatoryMetric) where no source system
 * feed exists. Limits:
 * - CRAR minimum follows the SDD: 9% for a Tier 1 UCB, 12% otherwise.
 * - Limits marked `regulatory: false` are default appetite settings the bank
 *   should confirm against its Board-approved policy; they are shown with the
 *   word "default" beside them.
 * Amber is the last 10% before a limit (below 110% of a minimum, at or above
 * 90% of a maximum).
 */

export type Rag = "GREEN" | "AMBER" | "RED";
export type MetricUnit = "PERCENT" | "AMOUNT" | "COUNT" | "YEARS";
export type UcbTierValue = "TIER_1" | "TIER_2" | "TIER_3" | "TIER_4";
export type FyQuarter =
  "Q1_APR_JUN" | "Q2_JUL_SEP" | "Q3_OCT_DEC" | "Q4_JAN_MAR";

export const FY_QUARTERS: readonly FyQuarter[] = [
  "Q1_APR_JUN",
  "Q2_JUL_SEP",
  "Q3_OCT_DEC",
  "Q4_JAN_MAR",
];

export const RISK_DASHBOARDS = [
  {
    id: "CAPITAL",
    title: "Capital adequacy",
    alignment: "Master Circular on Capital Adequacy",
  },
  {
    id: "ASSET_QUALITY",
    title: "Asset quality",
    alignment: "IRAC norms; large exposure framework",
  },
  {
    id: "LIQUIDITY",
    title: "Liquidity risk",
    alignment: "ALM guidelines for UCBs",
  },
  {
    id: "INVESTMENT",
    title: "Investment and market risk",
    alignment: "Investment guidelines for UCBs",
  },
  {
    id: "OPERATIONAL",
    title: "Operational risk",
    alignment: "Operational risk framework",
  },
  {
    id: "CONCENTRATION",
    title: "Credit concentration",
    alignment: "Exposure norms for UCBs",
  },
] as const;

export type RiskDashboardId = (typeof RISK_DASHBOARDS)[number]["id"];

export type LimitRule =
  | {
      kind: "MIN" | "MAX";
      /** A fixed limit, or one that depends on the bank's UCB tier. */
      limit: number | ((ctx: RiskContext) => number);
      regulatory: boolean;
      basis: string;
    }
  | {
      kind: "MIN_OF_KEY";
      /** Another metric whose value is the minimum, e.g. SLR required. */
      limitKey: string;
      regulatory: boolean;
      basis: string;
    };

export interface RiskMetricDefinition {
  key: string;
  label: string;
  dashboard: RiskDashboardId;
  unit: MetricUnit;
  help: string;
  rule?: LimitRule;
}

export interface RiskContext {
  tier: UcbTierValue;
}

/** SDD p70: CRAR vs 9% for a Tier 1 UCB, 12% for the others. */
export function crarMinimum(tier: UcbTierValue): number {
  return tier === "TIER_1" ? 9 : 12;
}

export const RISK_METRICS: readonly RiskMetricDefinition[] = [
  // Capital adequacy
  {
    key: "CRAR_PCT",
    label: "CRAR",
    dashboard: "CAPITAL",
    unit: "PERCENT",
    help: "Capital to risk-weighted assets ratio at quarter end.",
    rule: {
      kind: "MIN",
      limit: (ctx) => crarMinimum(ctx.tier),
      regulatory: true,
      basis: "9% for a Tier 1 UCB, 12% for Tier 2–4",
    },
  },
  {
    key: "TIER1_RATIO_PCT",
    label: "Tier 1 capital ratio",
    dashboard: "CAPITAL",
    unit: "PERCENT",
    help: "Tier 1 capital as a share of risk-weighted assets.",
  },
  {
    key: "NET_WORTH",
    label: "Net worth",
    dashboard: "CAPITAL",
    unit: "AMOUNT",
    help: "Net worth at quarter end.",
    rule: {
      kind: "MIN_OF_KEY",
      limitKey: "NET_WORTH_REQUIRED",
      regulatory: true,
      basis: "Minimum net worth under the phase-in requirement",
    },
  },
  {
    key: "NET_WORTH_REQUIRED",
    label: "Net worth required (phase-in)",
    dashboard: "CAPITAL",
    unit: "AMOUNT",
    help: "Minimum net worth applicable to the bank at this quarter.",
  },
  // Asset quality
  {
    key: "GNPA_PCT",
    label: "Gross NPA",
    dashboard: "ASSET_QUALITY",
    unit: "PERCENT",
    help: "Gross NPAs as a share of gross advances.",
  },
  {
    key: "NNPA_PCT",
    label: "Net NPA",
    dashboard: "ASSET_QUALITY",
    unit: "PERCENT",
    help: "Net NPAs as a share of net advances.",
    rule: {
      kind: "MAX",
      limit: 6,
      regulatory: false,
      basis: "Default: 6%, the PCA risk threshold for UCBs",
    },
  },
  {
    key: "PCR_PCT",
    label: "Provision coverage",
    dashboard: "ASSET_QUALITY",
    unit: "PERCENT",
    help: "Provisions held as a share of gross NPAs.",
  },
  {
    key: "SMA0_AMOUNT",
    label: "SMA-0",
    dashboard: "ASSET_QUALITY",
    unit: "AMOUNT",
    help: "Outstanding in accounts overdue 1–30 days.",
  },
  {
    key: "SMA1_AMOUNT",
    label: "SMA-1",
    dashboard: "ASSET_QUALITY",
    unit: "AMOUNT",
    help: "Outstanding in accounts overdue 31–60 days.",
  },
  {
    key: "SMA2_AMOUNT",
    label: "SMA-2",
    dashboard: "ASSET_QUALITY",
    unit: "AMOUNT",
    help: "Outstanding in accounts overdue 61–90 days.",
  },
  // Liquidity
  {
    key: "SLR_MAINTAINED_PCT",
    label: "SLR maintained",
    dashboard: "LIQUIDITY",
    unit: "PERCENT",
    help: "SLR maintained as a share of NDTL.",
    rule: {
      kind: "MIN_OF_KEY",
      limitKey: "SLR_REQUIRED_PCT",
      regulatory: true,
      basis: "SLR prescribed for the quarter",
    },
  },
  {
    key: "SLR_REQUIRED_PCT",
    label: "SLR required",
    dashboard: "LIQUIDITY",
    unit: "PERCENT",
    help: "SLR prescribed for the quarter.",
  },
  {
    key: "LCR_PCT",
    label: "LCR",
    dashboard: "LIQUIDITY",
    unit: "PERCENT",
    help: "Liquidity coverage ratio, if applicable to the bank.",
    rule: {
      kind: "MIN",
      limit: 100,
      regulatory: true,
      basis: "100% where LCR applies",
    },
  },
  {
    key: "TOP20_DEPOSITORS_PCT",
    label: "Top 20 depositors",
    dashboard: "LIQUIDITY",
    unit: "PERCENT",
    help: "Deposits of the 20 largest depositors as a share of total deposits.",
  },
  {
    key: "INTERBANK_LIABILITIES_PCT",
    label: "Inter-bank dependence",
    dashboard: "LIQUIDITY",
    unit: "PERCENT",
    help: "Inter-bank borrowings as a share of total liabilities.",
  },
  // Investment and market risk
  {
    key: "SLR_PORTFOLIO",
    label: "SLR portfolio",
    dashboard: "INVESTMENT",
    unit: "AMOUNT",
    help: "Book value of SLR securities.",
  },
  {
    key: "NON_SLR_PORTFOLIO",
    label: "Non-SLR portfolio",
    dashboard: "INVESTMENT",
    unit: "AMOUNT",
    help: "Book value of non-SLR investments.",
  },
  {
    key: "NON_SLR_PCT_DEPOSITS",
    label: "Non-SLR to deposits",
    dashboard: "INVESTMENT",
    unit: "PERCENT",
    help: "Non-SLR investments as a share of the previous March's deposits.",
    rule: {
      kind: "MAX",
      limit: 10,
      regulatory: false,
      basis: "Default: 10% of deposits",
    },
  },
  {
    key: "MTM_DEPRECIATION",
    label: "MTM depreciation",
    dashboard: "INVESTMENT",
    unit: "AMOUNT",
    help: "Net mark-to-market depreciation on AFS/HFT holdings.",
  },
  {
    key: "TOP_BROKER_SHARE_PCT",
    label: "Largest broker share",
    dashboard: "INVESTMENT",
    unit: "PERCENT",
    help: "Share of the year's transactions routed through one broker.",
    rule: {
      kind: "MAX",
      limit: 5,
      regulatory: false,
      basis: "Default: 5% of total transactions",
    },
  },
  {
    key: "MODIFIED_DURATION",
    label: "Modified duration",
    dashboard: "INVESTMENT",
    unit: "YEARS",
    help: "Portfolio modified duration.",
  },
  // Operational risk
  {
    key: "FRAUD_CASES",
    label: "Fraud cases",
    dashboard: "OPERATIONAL",
    unit: "COUNT",
    help: "Frauds reported in the quarter.",
  },
  {
    key: "FRAUD_AMOUNT",
    label: "Amount involved in frauds",
    dashboard: "OPERATIONAL",
    unit: "AMOUNT",
    help: "Amount involved in frauds reported in the quarter.",
  },
  {
    key: "STAFF_ISSUES",
    label: "Staff-related issues",
    dashboard: "OPERATIONAL",
    unit: "COUNT",
    help: "Disciplinary or staff accountability cases opened.",
  },
  {
    key: "IT_INCIDENTS",
    label: "IT incidents",
    dashboard: "OPERATIONAL",
    unit: "COUNT",
    help: "IT and cyber incidents logged in the quarter.",
  },
  // Credit concentration
  {
    key: "TOP10_BORROWERS_PCT",
    label: "Top 10 borrowers",
    dashboard: "CONCENTRATION",
    unit: "PERCENT",
    help: "Exposure to the 10 largest borrowers as a share of total advances.",
  },
  {
    key: "TOP20_BORROWERS_PCT",
    label: "Top 20 borrowers",
    dashboard: "CONCENTRATION",
    unit: "PERCENT",
    help: "Exposure to the 20 largest borrowers as a share of total advances.",
  },
  {
    key: "LARGEST_BORROWER_PCT_T1",
    label: "Largest single borrower",
    dashboard: "CONCENTRATION",
    unit: "PERCENT",
    help: "Largest single-borrower exposure as a share of Tier 1 capital.",
    rule: {
      kind: "MAX",
      limit: 10,
      regulatory: false,
      basis: "Default: 10% of Tier 1 capital",
    },
  },
  {
    key: "LARGEST_GROUP_PCT_T1",
    label: "Largest borrower group",
    dashboard: "CONCENTRATION",
    unit: "PERCENT",
    help: "Largest group exposure as a share of Tier 1 capital.",
    rule: {
      kind: "MAX",
      limit: 25,
      regulatory: false,
      basis: "Default: 25% of Tier 1 capital",
    },
  },
  {
    key: "LARGEST_SECTOR_PCT",
    label: "Largest sector",
    dashboard: "CONCENTRATION",
    unit: "PERCENT",
    help: "Largest sector exposure as a share of total advances.",
  },
];

const METRIC_BY_KEY = new Map(RISK_METRICS.map((m) => [m.key, m]));

export function isRiskMetricKey(key: string): boolean {
  return METRIC_BY_KEY.has(key);
}

export function getRiskMetric(key: string): RiskMetricDefinition | undefined {
  return METRIC_BY_KEY.get(key);
}

// ─── Evaluation ────────────────────────────────────────────────────────────

export type MetricValues = Readonly<Record<string, number | undefined>>;

export interface EvaluatedRiskMetric {
  key: string;
  label: string;
  unit: MetricUnit;
  value: number | null;
  limit: number | null;
  direction: "MIN" | "MAX" | null;
  regulatory: boolean;
  basis: string | null;
  rag: Rag | null;
}

const AMBER_BAND = 0.1;

export function ragAgainstLimit(
  value: number,
  limit: number,
  direction: "MIN" | "MAX",
): Rag {
  if (direction === "MIN") {
    if (value < limit) return "RED";
    if (value < limit * (1 + AMBER_BAND)) return "AMBER";
    return "GREEN";
  }
  if (value > limit) return "RED";
  if (value >= limit * (1 - AMBER_BAND)) return "AMBER";
  return "GREEN";
}

export function evaluateRiskMetric(
  def: RiskMetricDefinition,
  values: MetricValues,
  ctx: RiskContext,
): EvaluatedRiskMetric {
  const raw = values[def.key];
  const value = raw == null || !Number.isFinite(raw) ? null : raw;
  let limit: number | null = null;
  let direction: "MIN" | "MAX" | null = null;
  if (def.rule) {
    if (def.rule.kind === "MIN_OF_KEY") {
      const l = values[def.rule.limitKey];
      limit = l == null || !Number.isFinite(l) ? null : l;
      direction = "MIN";
    } else {
      limit =
        typeof def.rule.limit === "function"
          ? def.rule.limit(ctx)
          : def.rule.limit;
      direction = def.rule.kind;
    }
  }
  return {
    key: def.key,
    label: def.label,
    unit: def.unit,
    value,
    limit,
    direction,
    regulatory: def.rule?.regulatory ?? false,
    basis: def.rule?.basis ?? null,
    rag:
      value != null && limit != null && direction
        ? ragAgainstLimit(value, limit, direction)
        : null,
  };
}

export interface EvaluatedDashboard {
  id: RiskDashboardId;
  title: string;
  alignment: string;
  metrics: EvaluatedRiskMetric[];
  /** Worst RAG of the dashboard's limit-checked metrics. */
  rag: Rag | null;
  breaches: number;
  entered: number;
}

const RAG_ORDER: Record<Rag, number> = { GREEN: 0, AMBER: 1, RED: 2 };

export function evaluateDashboards(
  values: MetricValues,
  ctx: RiskContext,
): EvaluatedDashboard[] {
  return RISK_DASHBOARDS.map((d) => {
    const metrics = RISK_METRICS.filter((m) => m.dashboard === d.id).map((m) =>
      evaluateRiskMetric(m, values, ctx),
    );
    let rag: Rag | null = null;
    for (const m of metrics) {
      if (m.rag && (rag === null || RAG_ORDER[m.rag] > RAG_ORDER[rag]))
        rag = m.rag;
    }
    return {
      id: d.id,
      title: d.title,
      alignment: d.alignment,
      metrics,
      rag,
      breaches: metrics.filter((m) => m.rag === "RED").length,
      entered: metrics.filter((m) => m.value != null).length,
    };
  });
}

// ─── Input validation ──────────────────────────────────────────────────────

/** Null when valid, else the reason. */
export function validateRiskMetricValue(
  key: string,
  value: number,
): string | null {
  const def = METRIC_BY_KEY.get(key);
  if (!def) return `Unknown metric "${key}".`;
  if (!Number.isFinite(value)) return `${def.label} must be a number.`;
  switch (def.unit) {
    case "COUNT":
      if (!Number.isInteger(value) || value < 0)
        return `${def.label} must be a whole number, zero or more.`;
      return null;
    case "PERCENT":
      // CRAR and net worth can be negative for a weak bank; nothing sane is past ±1000%.
      if (value < -1000 || value > 1000)
        return `${def.label} must be a percentage between -1000 and 1000.`;
      return null;
    case "YEARS":
      if (value < 0 || value > 100)
        return `${def.label} must be between 0 and 100 years.`;
      return null;
    case "AMOUNT":
      if (Math.abs(value) >= 1e14) return `${def.label} is too large.`;
      return null;
  }
}

// ─── Quarters ──────────────────────────────────────────────────────────────

export interface QuarterRef {
  /** First calendar year of the fiscal year: 2026 means FY 2026-27. */
  fiscalYear: number;
  quarter: FyQuarter;
}

const QUARTER_PARAM = /^(\d{4})-Q([1-4])$/;

/** "2026-Q3" → { fiscalYear: 2026, quarter: "Q3_OCT_DEC" }; null when malformed. */
export function parseQuarterParam(
  value: string | null | undefined,
): QuarterRef | null {
  if (!value) return null;
  const m = QUARTER_PARAM.exec(value);
  if (!m) return null;
  return { fiscalYear: Number(m[1]), quarter: FY_QUARTERS[Number(m[2]) - 1] };
}

export function quarterParam(ref: QuarterRef): string {
  return `${ref.fiscalYear}-Q${FY_QUARTERS.indexOf(ref.quarter) + 1}`;
}

/** { 2026, Q3_OCT_DEC } → "Q3 FY 2026-27" */
export function quarterLabel(ref: QuarterRef): string {
  const n = FY_QUARTERS.indexOf(ref.quarter) + 1;
  return `Q${n} FY ${ref.fiscalYear}-${String(ref.fiscalYear + 1).slice(2)}`;
}

/** Monotonic ordinal for sorting and stepping. */
export function quarterOrdinal(ref: QuarterRef): number {
  return ref.fiscalYear * 4 + FY_QUARTERS.indexOf(ref.quarter);
}

export function quarterFromOrdinal(ordinal: number): QuarterRef {
  return {
    fiscalYear: Math.floor(ordinal / 4),
    quarter: FY_QUARTERS[((ordinal % 4) + 4) % 4],
  };
}

/** The fiscal quarter containing a calendar date (passed in; no clock). */
export function quarterOfDate(date: Date): QuarterRef {
  const month = date.getMonth();
  const year = date.getFullYear();
  const fiscalYear = month < 3 ? year - 1 : year;
  const quarter: FyQuarter =
    month < 3
      ? "Q4_JAN_MAR"
      : month < 6
        ? "Q1_APR_JUN"
        : month < 9
          ? "Q2_JUL_SEP"
          : "Q3_OCT_DEC";
  return { fiscalYear, quarter };
}

export interface StoredMetric extends QuarterRef {
  metricKey: string;
  value: number;
}

/** Values for one quarter, keyed by metric. */
export function valuesForQuarter(
  rows: readonly StoredMetric[],
  ref: QuarterRef,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.fiscalYear === ref.fiscalYear && r.quarter === ref.quarter) {
      out[r.metricKey] = r.value;
    }
  }
  return out;
}

export type SeriesPoint = { period: string } & Record<
  string,
  number | string | null
>;

/**
 * Trend series ending at `end`, `count` quarters long, oldest first. A
 * quarter with no value for a key carries null (a gap, not a zero).
 */
export function buildQuarterSeries(
  rows: readonly StoredMetric[],
  keys: readonly string[],
  end: QuarterRef,
  count: number,
): SeriesPoint[] {
  const endOrd = quarterOrdinal(end);
  const points: SeriesPoint[] = [];
  for (let ord = endOrd - count + 1; ord <= endOrd; ord++) {
    const ref = quarterFromOrdinal(ord);
    const values = valuesForQuarter(rows, ref);
    const point: SeriesPoint = {
      period: `Q${FY_QUARTERS.indexOf(ref.quarter) + 1} ${ref.fiscalYear}-${String(ref.fiscalYear + 1).slice(2)}`,
    };
    for (const k of keys) point[k] = values[k] ?? null;
    points.push(point);
  }
  return points;
}
