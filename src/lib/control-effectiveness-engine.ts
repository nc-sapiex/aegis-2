/**
 * Control effectiveness analytics (SDD M9, page 45).
 *
 * Pure: takes concluded work-program results and returns pass rates by
 * control, by process area, by branch, by area × branch (the heatmap) and by
 * period (the trend). No Prisma, no clock — dates arrive as values.
 *
 * Pass rate = effective / (effective + ineffective). NOT_TESTED results and
 * rows with no conclusion are counted but kept out of the denominator; an
 * empty denominator yields null, never 0 or NaN. The legacy
 * PARTIALLY_EFFECTIVE value counts as ineffective: a control that only
 * partly works did not pass its test.
 */

export const CONTROL_CONCLUSIONS = [
  "EFFECTIVE",
  "INEFFECTIVE",
  "NOT_TESTED",
] as const;
export type ControlConclusion = (typeof CONTROL_CONCLUSIONS)[number];

export type PeriodGranularity = "month" | "quarter";

export interface ControlTestResult {
  controlId: string;
  controlCode: string;
  processArea: string;
  isKeyControl?: boolean;
  branchId: string | null;
  branchName: string | null;
  /** Stored result string; null when the item has no conclusion yet. */
  result: string | null;
  /** When the test was concluded; null rows are excluded from the trend. */
  testedAt: Date | null;
}

export interface PassRateCell {
  effective: number;
  ineffective: number;
  notTested: number;
  /** effective / (effective + ineffective), or null with no tested rows. */
  passRate: number | null;
}

export interface ControlRate extends PassRateCell {
  controlId: string;
  controlCode: string;
  processArea: string;
  isKeyControl: boolean;
}

export interface GroupRate extends PassRateCell {
  key: string;
  label: string;
}

export interface PeriodRate extends PassRateCell {
  period: string;
}

export type Trend = "improving" | "degrading" | "stable" | "insufficient";

export interface EffectivenessSummary {
  overall: PassRateCell;
  byControl: ControlRate[];
  byArea: GroupRate[];
  byBranch: GroupRate[];
  /** heatmap[area][branchKey] */
  heatmap: { areas: string[]; branches: GroupRate[]; cells: HeatmapCell[] };
  byPeriod: PeriodRate[];
  trend: Trend;
}

export interface HeatmapCell extends PassRateCell {
  area: string;
  branchKey: string;
}

const NO_BRANCH_KEY = "__none__";
/** Change in pass rate (0–1) between the last two periods that counts as movement. */
export const TREND_THRESHOLD = 0.05;

/** Normalise a stored result string into a conclusion, or null. */
export function normalizeConclusion(
  result: string | null | undefined,
): ControlConclusion | null {
  switch (result) {
    case "EFFECTIVE":
      return "EFFECTIVE";
    case "INEFFECTIVE":
    case "PARTIALLY_EFFECTIVE":
      return "INEFFECTIVE";
    case "NOT_TESTED":
      return "NOT_TESTED";
    default:
      return null;
  }
}

function emptyCell(): PassRateCell {
  return { effective: 0, ineffective: 0, notTested: 0, passRate: null };
}

function add(cell: PassRateCell, conclusion: ControlConclusion): void {
  if (conclusion === "EFFECTIVE") cell.effective++;
  else if (conclusion === "INEFFECTIVE") cell.ineffective++;
  else cell.notTested++;
}

function finish<T extends PassRateCell>(cell: T): T {
  const tested = cell.effective + cell.ineffective;
  cell.passRate = tested === 0 ? null : cell.effective / tested;
  return cell;
}

/** Calendar bucket label for a date, in UTC: "2026-04" or "2026-Q2". */
export function periodKey(date: Date, granularity: PeriodGranularity): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0-11
  if (granularity === "quarter") {
    return `${year}-Q${Math.floor(month / 3) + 1}`;
  }
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/** Direction of the pass rate between the last two periods that have tested rows. */
export function trendOf(
  periods: PeriodRate[],
  threshold = TREND_THRESHOLD,
): Trend {
  const rated = periods.filter((p) => p.passRate !== null);
  if (rated.length < 2) return "insufficient";
  const prev = rated[rated.length - 2].passRate as number;
  const last = rated[rated.length - 1].passRate as number;
  const delta = last - prev;
  if (delta >= threshold) return "improving";
  if (delta <= -threshold) return "degrading";
  return "stable";
}

export function computeControlEffectiveness(
  results: ControlTestResult[],
  options: { granularity?: PeriodGranularity } = {},
): EffectivenessSummary {
  const granularity = options.granularity ?? "quarter";
  const overall = emptyCell();
  const byControl = new Map<string, ControlRate>();
  const byArea = new Map<string, GroupRate>();
  const byBranch = new Map<string, GroupRate>();
  const cells = new Map<string, HeatmapCell>();
  const byPeriod = new Map<string, PeriodRate>();

  for (const r of results) {
    const conclusion = normalizeConclusion(r.result);
    if (!conclusion) continue; // not concluded yet: no signal either way

    add(overall, conclusion);

    let control = byControl.get(r.controlId);
    if (!control) {
      control = {
        ...emptyCell(),
        controlId: r.controlId,
        controlCode: r.controlCode,
        processArea: r.processArea,
        isKeyControl: r.isKeyControl ?? false,
      };
      byControl.set(r.controlId, control);
    }
    add(control, conclusion);

    let area = byArea.get(r.processArea);
    if (!area) {
      area = { ...emptyCell(), key: r.processArea, label: r.processArea };
      byArea.set(r.processArea, area);
    }
    add(area, conclusion);

    const branchKey = r.branchId ?? NO_BRANCH_KEY;
    let branch = byBranch.get(branchKey);
    if (!branch) {
      branch = {
        ...emptyCell(),
        key: branchKey,
        label: r.branchName ?? "No branch",
      };
      byBranch.set(branchKey, branch);
    }
    add(branch, conclusion);

    const cellKey = `${r.processArea}\u0000${branchKey}`;
    let cell = cells.get(cellKey);
    if (!cell) {
      cell = { ...emptyCell(), area: r.processArea, branchKey };
      cells.set(cellKey, cell);
    }
    add(cell, conclusion);

    if (r.testedAt) {
      const key = periodKey(r.testedAt, granularity);
      let period = byPeriod.get(key);
      if (!period) {
        period = { ...emptyCell(), period: key };
        byPeriod.set(key, period);
      }
      add(period, conclusion);
    }
  }

  const periods = [...byPeriod.values()]
    .map(finish)
    .sort((a, b) => a.period.localeCompare(b.period));
  const areas = [...byArea.values()]
    .map(finish)
    .sort((a, b) => a.label.localeCompare(b.label));
  const branches = [...byBranch.values()]
    .map(finish)
    .sort((a, b) => a.label.localeCompare(b.label));

  return {
    overall: finish(overall),
    byControl: [...byControl.values()]
      .map(finish)
      // weakest first, untested last, then by code
      .sort(
        (a, b) =>
          (a.passRate ?? 2) - (b.passRate ?? 2) ||
          a.controlCode.localeCompare(b.controlCode),
      ),
    byArea: areas,
    byBranch: branches,
    heatmap: {
      areas: areas.map((a) => a.key),
      branches,
      cells: [...cells.values()].map(finish),
    },
    byPeriod: periods,
    trend: trendOf(periods),
  };
}

/** Look up one heatmap cell; undefined when the area/branch pair has no results. */
export function heatmapCell(
  summary: EffectivenessSummary,
  area: string,
  branchKey: string,
): HeatmapCell | undefined {
  return summary.heatmap.cells.find(
    (c) => c.area === area && c.branchKey === branchKey,
  );
}
