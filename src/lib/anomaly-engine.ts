/**
 * M11 anomaly detection (SDD p.48). Pure: values in, ranked anomalies out.
 * No Prisma, no clock, no Math.random — the isolation forest takes a seeded
 * generator so the same input always ranks the same way.
 *
 * Three detectors, all explainable to an auditor:
 *
 * 1. Temporal — a branch's latest period against its own history, robust
 *    z-score on median / MAD (Iglewicz & Hoaglin modified z).
 * 2. Peer — a branch's latest value against every branch's value for the
 *    same metric in the same period.
 * 3. Isolation forest — the branch's latest feature vector (several metrics
 *    at once) against its peers; catches unusual combinations that no single
 *    metric flags. The explanation names the features most out of line.
 */
import { formatAmount } from "./format-amount";

// ─── Seeded PRNG ────────────────────────────────────────────────────────────

/** A generator returning floats in [0, 1). */
export type Rng = () => number;

/** mulberry32: small, fast, deterministic for a given 32-bit seed. */
export function createSeededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Robust statistics ──────────────────────────────────────────────────────

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function medianAbsoluteDeviation(
  values: readonly number[],
  center = median(values),
): number {
  return median(values.map((v) => Math.abs(v - center)));
}

/** Scale factors that make MAD / mean-AD consistent with a normal sigma. */
const MAD_TO_SIGMA = 1.4826;
const MEAN_AD_TO_SIGMA = 1.253314;

/**
 * Robust z-score of `value` against `reference`.
 *
 * scale = 1.4826·MAD; when MAD is 0 (more than half the reference is
 * identical) fall back to 1.2533·mean absolute deviation; never below
 * `minScale`. Returns null when the scale is still 0 or the reference is
 * empty — "cannot score" rather than Infinity.
 */
export function robustZScore(
  value: number,
  reference: readonly number[],
  minScale = 0,
): { z: number; baseline: number } | null {
  if (reference.length === 0) return null;
  const baseline = median(reference);
  const mad = medianAbsoluteDeviation(reference, baseline);
  let scale = MAD_TO_SIGMA * mad;
  if (scale === 0) {
    const meanAd =
      reference.reduce((s, v) => s + Math.abs(v - baseline), 0) /
      reference.length;
    scale = MEAN_AD_TO_SIGMA * meanAd;
  }
  scale = Math.max(scale, minScale);
  if (scale === 0 || !Number.isFinite(scale)) return null;
  return { z: (value - baseline) / scale, baseline };
}

// ─── Metrics ────────────────────────────────────────────────────────────────

export type MetricKey =
  | "observations_total"
  | "observations_high_critical"
  | "compliance_overdue"
  | "cash_difference"
  | "ram_parameter";

interface MetricDefinition {
  label: string;
  /** Floor on the robust scale, in the metric's own unit. */
  minScale: number;
  /** "up" flags only increases; "both" flags any departure. */
  direction: "up" | "both";
  /** Score the change between consecutive periods, not the level. */
  differenced: boolean;
  format: (value: number) => string;
}

const count = (v: number) => String(Math.round(v * 10) / 10);

export const METRIC_DEFINITIONS: Record<MetricKey, MetricDefinition> = {
  observations_total: {
    label: "Observations raised",
    minScale: 1,
    direction: "up",
    differenced: false,
    format: count,
  },
  observations_high_critical: {
    label: "High and critical observations",
    minScale: 1,
    direction: "up",
    differenced: false,
    format: count,
  },
  compliance_overdue: {
    label: "Compliance items overdue",
    minScale: 1,
    direction: "up",
    differenced: false,
    format: count,
  },
  cash_difference: {
    label: "Cash difference at verification",
    minScale: 1000,
    direction: "up",
    differenced: false,
    format: (v) => formatAmount(v),
  },
  ram_parameter: {
    label: "RAM parameter change",
    minScale: 0.5,
    direction: "both",
    differenced: true,
    format: (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)),
  },
};

export interface MetricPoint {
  /** Sortable period key, e.g. "2026-Q2" or "2025-26". */
  period: string;
  value: number;
}

export interface MetricSeries {
  branchId: string;
  branchName: string;
  metric: MetricKey;
  /** Sub-key, e.g. the RAM parameter code. */
  subKey?: string;
  /** Human label for the sub-key, e.g. "CR-05 Overdue loans". */
  subLabel?: string;
  points: MetricPoint[];
}

export interface BranchFeatureRow {
  branchId: string;
  branchName: string;
  /** Feature name → value; every row should carry the same keys. */
  features: Record<string, number>;
}

export type AnomalyMethod = "temporal" | "peer" | "isolation_forest";

export interface Anomaly {
  id: string;
  branchId: string;
  branchName: string;
  metric: MetricKey | "multivariate";
  metricLabel: string;
  period: string | null;
  value: number | null;
  baseline: number | null;
  /** Robust z (temporal/peer) or isolation score (forest). */
  score: number;
  /** 0–1 ranking key comparable across methods. */
  strength: number;
  methods: AnomalyMethod[];
  direction: "up" | "down" | null;
  explanation: string;
}

export interface AnomalyOptions {
  /** |robust z| at or above which a point is anomalous. Default 3.5. */
  zThreshold?: number;
  /** Prior points a series needs for the temporal test. Default 4. */
  minHistory?: number;
  /** Branches a period needs for the peer test. Default 5. */
  minPeers?: number;
  /**
   * Branches the isolation forest needs. Default 10: below that a forest
   * isolates whichever branch merely has data others lack.
   */
  forestMinRows?: number;
  /** Isolation score at or above which a row is anomalous. Default 0.62. */
  forestThreshold?: number;
  forestTrees?: number;
  forestSampleSize?: number;
}

const DEFAULTS: Required<AnomalyOptions> = {
  zThreshold: 3.5,
  minHistory: 4,
  minPeers: 5,
  forestMinRows: 10,
  forestThreshold: 0.62,
  forestTrees: 100,
  forestSampleSize: 256,
};

/**
 * Map an isolation score to 0–1 on the same footing as zStrength: the
 * threshold sits at 0.5 and a score of 1 at 1.
 */
function forestStrength(score: number, threshold: number): number {
  if (threshold >= 1) return 0.5;
  return Math.min(
    1,
    Math.max(0, 0.5 + (0.5 * (score - threshold)) / (1 - threshold)),
  );
}

/** Map |z| to 0–1 so the threshold sits at 0.5 and 2× threshold at 0.75. */
function zStrength(z: number, threshold: number): number {
  return 1 - Math.pow(0.5, Math.abs(z) / threshold);
}

function seriesLabel(s: {
  metric: MetricKey;
  subKey?: string;
  subLabel?: string;
}): string {
  const base = METRIC_DEFINITIONS[s.metric].label;
  return s.subLabel || s.subKey ? `${base}: ${s.subLabel ?? s.subKey}` : base;
}

function prepared(series: MetricSeries): MetricPoint[] {
  const points = [...series.points].sort((a, b) =>
    a.period < b.period ? -1 : a.period > b.period ? 1 : 0,
  );
  if (!METRIC_DEFINITIONS[series.metric].differenced) return points;
  const diffs: MetricPoint[] = [];
  for (let i = 1; i < points.length; i++) {
    diffs.push({
      period: points[i].period,
      value: points[i].value - points[i - 1].value,
    });
  }
  return diffs;
}

function flagged(
  z: number,
  threshold: number,
  direction: MetricDefinition["direction"],
) {
  return direction === "up" ? z >= threshold : Math.abs(z) >= threshold;
}

function anomalyId(
  branchId: string,
  metric: string,
  subKey: string | undefined,
  period: string | null,
) {
  return [branchId, metric, subKey ?? "", period ?? ""].join("|");
}

// ─── Temporal + peer ────────────────────────────────────────────────────────

export function detectTemporalAnomalies(
  series: readonly MetricSeries[],
  options: AnomalyOptions = {},
): Anomaly[] {
  const o = { ...DEFAULTS, ...options };
  const out: Anomaly[] = [];
  for (const s of series) {
    const def = METRIC_DEFINITIONS[s.metric];
    const points = prepared(s);
    if (points.length < o.minHistory + 1) continue;
    const latest = points[points.length - 1];
    const history = points.slice(0, -1).map((p) => p.value);
    const r = robustZScore(latest.value, history, def.minScale);
    if (!r || !flagged(r.z, o.zThreshold, def.direction)) continue;
    const label = seriesLabel(s);
    out.push({
      id: anomalyId(s.branchId, s.metric, s.subKey, latest.period),
      branchId: s.branchId,
      branchName: s.branchName,
      metric: s.metric,
      metricLabel: label,
      period: latest.period,
      value: latest.value,
      baseline: r.baseline,
      score: r.z,
      strength: zStrength(r.z, o.zThreshold),
      methods: ["temporal"],
      direction: r.z >= 0 ? "up" : "down",
      explanation: `${label}: ${def.format(latest.value)} in ${latest.period} against a typical ${def.format(r.baseline)} over this branch's previous ${history.length} periods (robust z ${r.z.toFixed(1)}).`,
    });
  }
  return out;
}

export function detectPeerAnomalies(
  series: readonly MetricSeries[],
  options: AnomalyOptions = {},
): Anomaly[] {
  const o = { ...DEFAULTS, ...options };
  // Group the latest point of each series by metric + subKey + period.
  const groups = new Map<
    string,
    { series: MetricSeries; point: MetricPoint }[]
  >();
  for (const s of series) {
    const points = prepared(s);
    if (points.length === 0) continue;
    const point = points[points.length - 1];
    const key = `${s.metric}|${s.subKey ?? ""}|${point.period}`;
    const list = groups.get(key) ?? [];
    list.push({ series: s, point });
    groups.set(key, list);
  }

  const out: Anomaly[] = [];
  for (const members of groups.values()) {
    if (members.length < o.minPeers) continue;
    const values = members.map((m) => m.point.value);
    for (const { series: s, point } of members) {
      const def = METRIC_DEFINITIONS[s.metric];
      const r = robustZScore(point.value, values, def.minScale);
      if (!r || !flagged(r.z, o.zThreshold, def.direction)) continue;
      const label = seriesLabel(s);
      out.push({
        id: anomalyId(s.branchId, s.metric, s.subKey, point.period),
        branchId: s.branchId,
        branchName: s.branchName,
        metric: s.metric,
        metricLabel: label,
        period: point.period,
        value: point.value,
        baseline: r.baseline,
        score: r.z,
        strength: zStrength(r.z, o.zThreshold),
        methods: ["peer"],
        direction: r.z >= 0 ? "up" : "down",
        explanation: `${label}: ${def.format(point.value)} in ${point.period} against a peer median of ${def.format(r.baseline)} across ${members.length} branches (robust z ${r.z.toFixed(1)}).`,
      });
    }
  }
  return out;
}

// ─── Isolation forest ───────────────────────────────────────────────────────

const EULER_GAMMA = 0.5772156649;

/** Average path length of an unsuccessful BST search over n points. */
export function averagePathLength(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER_GAMMA) - (2 * (n - 1)) / n;
}

type IsoNode =
  | { leaf: true; size: number }
  | {
      leaf: false;
      feature: number;
      split: number;
      left: IsoNode;
      right: IsoNode;
    };

function buildTree(
  rows: readonly number[][],
  depth: number,
  maxDepth: number,
  rng: Rng,
): IsoNode {
  if (depth >= maxDepth || rows.length <= 1) {
    return { leaf: true, size: rows.length };
  }
  const dims = rows[0].length;
  const candidates: { feature: number; min: number; max: number }[] = [];
  for (let f = 0; f < dims; f++) {
    let min = Infinity;
    let max = -Infinity;
    for (const r of rows) {
      if (r[f] < min) min = r[f];
      if (r[f] > max) max = r[f];
    }
    if (max > min) candidates.push({ feature: f, min, max });
  }
  if (candidates.length === 0) return { leaf: true, size: rows.length };
  const pick = candidates[Math.floor(rng() * candidates.length)];
  const split = pick.min + rng() * (pick.max - pick.min);
  const left: number[][] = [];
  const right: number[][] = [];
  for (const r of rows) (r[pick.feature] < split ? left : right).push(r);
  return {
    leaf: false,
    feature: pick.feature,
    split,
    left: buildTree(left, depth + 1, maxDepth, rng),
    right: buildTree(right, depth + 1, maxDepth, rng),
  };
}

function pathLength(node: IsoNode, row: readonly number[], depth = 0): number {
  if (node.leaf) return depth + averagePathLength(node.size);
  return pathLength(
    row[node.feature] < node.split ? node.left : node.right,
    row,
    depth + 1,
  );
}

/** Partial Fisher–Yates: `k` distinct indices from 0..n-1. */
function sampleIndices(n: number, k: number, rng: Rng): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng() * (n - i));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, k);
}

/**
 * Isolation forest (Liu, Ting & Zhou 2008). Returns one score per row in
 * (0, 1]: ~0.5 or below is ordinary, close to 1 is easily isolated.
 */
export function isolationForestScores(
  data: readonly number[][],
  options: { trees?: number; sampleSize?: number; rng: Rng },
): number[] {
  const n = data.length;
  if (n < 2) return data.map(() => 0.5);
  const trees = options.trees ?? DEFAULTS.forestTrees;
  const psi = Math.min(options.sampleSize ?? DEFAULTS.forestSampleSize, n);
  const maxDepth = Math.ceil(Math.log2(psi));
  const forest: IsoNode[] = [];
  for (let t = 0; t < trees; t++) {
    const sample = sampleIndices(n, psi, options.rng).map((i) => data[i]);
    forest.push(buildTree(sample, 0, maxDepth, options.rng));
  }
  const c = averagePathLength(psi);
  return data.map((row) => {
    const mean =
      forest.reduce((s, tree) => s + pathLength(tree, row), 0) / forest.length;
    return Math.pow(2, -mean / c);
  });
}

export function detectMultivariateAnomalies(
  rows: readonly BranchFeatureRow[],
  rng: Rng,
  options: AnomalyOptions = {},
  featureLabels: Record<string, string> = {},
): Anomaly[] {
  const o = { ...DEFAULTS, ...options };
  if (rows.length < o.forestMinRows) return [];
  const keys = Array.from(
    new Set(rows.flatMap((r) => Object.keys(r.features))),
  ).sort();
  if (keys.length === 0) return [];
  const matrix = rows.map((r) => keys.map((k) => r.features[k] ?? 0));
  const scores = isolationForestScores(matrix, {
    trees: o.forestTrees,
    sampleSize: o.forestSampleSize,
    rng,
  });

  const out: Anomaly[] = [];
  rows.forEach((row, i) => {
    const score = scores[i];
    if (score < o.forestThreshold) return;
    // Explain with the features furthest from the peer median.
    const drivers = keys
      .map((k, f) => {
        const column = matrix.map((m) => m[f]);
        const r = robustZScore(matrix[i][f], column, 1e-9);
        return { key: k, value: matrix[i][f], r };
      })
      .filter((d) => d.r && Math.abs(d.r.z) >= 1)
      .sort((a, b) => Math.abs(b.r!.z) - Math.abs(a.r!.z))
      .slice(0, 3);
    const parts = drivers.map(
      (d) =>
        `${featureLabels[d.key] ?? d.key} ${count(d.value)} (peer median ${count(d.r!.baseline)})`,
    );
    out.push({
      id: anomalyId(row.branchId, "multivariate", undefined, null),
      branchId: row.branchId,
      branchName: row.branchName,
      metric: "multivariate",
      metricLabel: "Unusual combination of indicators",
      period: null,
      value: null,
      baseline: null,
      score,
      strength: forestStrength(score, o.forestThreshold),
      methods: ["isolation_forest"],
      direction: null,
      explanation:
        `Isolation score ${score.toFixed(2)} across ${rows.length} branches.` +
        (parts.length > 0 ? ` Most out of line: ${parts.join("; ")}.` : ""),
    });
  });
  return out;
}

// ─── Combined ranking ───────────────────────────────────────────────────────

export interface AnomalyInput {
  series: readonly MetricSeries[];
  /** Latest per-branch feature rows for the isolation forest (optional). */
  features?: readonly BranchFeatureRow[];
  featureLabels?: Record<string, string>;
}

/**
 * Run every detector, merge hits on the same branch/metric/period (keeping
 * the stronger and listing both methods), and rank by strength, then id.
 */
export function detectAnomalies(
  input: AnomalyInput,
  rng: Rng,
  options: AnomalyOptions = {},
): Anomaly[] {
  const all = [
    ...detectTemporalAnomalies(input.series, options),
    ...detectPeerAnomalies(input.series, options),
    ...(input.features
      ? detectMultivariateAnomalies(
          input.features,
          rng,
          options,
          input.featureLabels,
        )
      : []),
  ];
  const merged = new Map<string, Anomaly>();
  for (const a of all) {
    const prev = merged.get(a.id);
    if (!prev) {
      merged.set(a.id, a);
      continue;
    }
    const [strong, weak] = prev.strength >= a.strength ? [prev, a] : [a, prev];
    merged.set(a.id, {
      ...strong,
      methods: Array.from(new Set([...strong.methods, ...weak.methods])),
      explanation: `${strong.explanation} ${weak.explanation}`,
    });
  }
  return Array.from(merged.values()).sort(
    (a, b) => b.strength - a.strength || (a.id < b.id ? -1 : 1),
  );
}

// ─── Period helpers ─────────────────────────────────────────────────────────

/** Calendar quarter key, "2026-Q3", from a date (UTC). Sortable as a string. */
export function quarterKey(date: Date): string {
  return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}

/** The `count` quarter keys ending with the quarter containing `asOf`, oldest first. */
export function trailingQuarterKeys(asOf: Date, count: number): string[] {
  const keys: string[] = [];
  let year = asOf.getUTCFullYear();
  let q = Math.floor(asOf.getUTCMonth() / 3) + 1;
  for (let i = 0; i < count; i++) {
    keys.unshift(`${year}-Q${q}`);
    q -= 1;
    if (q === 0) {
      q = 4;
      year -= 1;
    }
  }
  return keys;
}

/** First instant (UTC) of the quarter `quartersBack` before the one containing `asOf`. */
export function quarterStart(asOf: Date, quartersBack = 0): Date {
  const q = Math.floor(asOf.getUTCMonth() / 3) - quartersBack;
  return new Date(Date.UTC(asOf.getUTCFullYear(), q * 3, 1));
}
