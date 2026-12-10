import { describe, expect, it } from "vitest";
import {
  averagePathLength,
  createSeededRng,
  detectAnomalies,
  detectMultivariateAnomalies,
  detectPeerAnomalies,
  detectTemporalAnomalies,
  isolationForestScores,
  median,
  medianAbsoluteDeviation,
  quarterKey,
  quarterStart,
  trailingQuarterKeys,
  robustZScore,
  type BranchFeatureRow,
  type MetricSeries,
} from "@/lib/anomaly-engine";

function series(
  branchId: string,
  metric: MetricSeries["metric"],
  values: number[],
  subKey?: string,
): MetricSeries {
  return {
    branchId,
    branchName: `Branch ${branchId}`,
    metric,
    subKey,
    points: values.map((value, i) => ({ period: `2026-Q${i + 1}`, value })),
  };
}

describe("robust statistics", () => {
  it("median handles odd, even and empty input", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  it("MAD is the median of absolute deviations", () => {
    expect(medianAbsoluteDeviation([1, 2, 3, 4, 100])).toBe(1);
  });

  it("robust z ignores a single outlier in the reference", () => {
    const r = robustZScore(10, [1, 2, 3, 4, 100]);
    expect(r).not.toBeNull();
    expect(r!.baseline).toBe(3);
    expect(r!.z).toBeCloseTo(7 / 1.4826, 5);
  });

  it("falls back to mean absolute deviation when MAD is 0", () => {
    const r = robustZScore(5, [0, 0, 0, 0, 4]);
    expect(r).not.toBeNull();
    expect(r!.z).toBeCloseTo(5 / (1.253314 * 0.8), 5);
  });

  it("returns null instead of Infinity on a constant reference", () => {
    expect(robustZScore(5, [0, 0, 0, 0])).toBeNull();
    expect(robustZScore(5, [])).toBeNull();
  });

  it("uses minScale on a constant reference", () => {
    expect(robustZScore(5, [0, 0, 0, 0], 1)!.z).toBe(5);
  });
});

describe("seeded PRNG", () => {
  it("is deterministic for a seed and stays in [0,1)", () => {
    const a = createSeededRng(42);
    const b = createSeededRng(42);
    const xs = Array.from({ length: 50 }, () => a());
    const ys = Array.from({ length: 50 }, () => b());
    expect(xs).toEqual(ys);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(createSeededRng(43)()).not.toBe(xs[0]);
  });
});

describe("temporal anomalies", () => {
  it("flags a spike against the branch's own history", () => {
    const out = detectTemporalAnomalies([
      series("A", "observations_high_critical", [1, 2, 1, 1, 9]),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].methods).toEqual(["temporal"]);
    expect(out[0].period).toBe("2026-Q5");
    expect(out[0].explanation).toContain("High and critical observations: 9");
  });

  it("ignores a series with too little history", () => {
    expect(
      detectTemporalAnomalies([
        series("A", "observations_high_critical", [1, 9]),
      ]),
    ).toEqual([]);
  });

  it("does not flag a drop on an up-only metric", () => {
    expect(
      detectTemporalAnomalies([
        series("A", "compliance_overdue", [9, 8, 9, 10, 0]),
      ]),
    ).toEqual([]);
  });

  it("scores RAM parameters on the change between periods, both ways", () => {
    const out = detectTemporalAnomalies([
      series("A", "ram_parameter", [3, 3.1, 3, 3.1, 3, 0.5], "CR-05"),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].direction).toBe("down");
    expect(out[0].metricLabel).toBe("RAM parameter change: CR-05");
  });
});

describe("peer anomalies", () => {
  it("flags the branch far above its peers in the same period", () => {
    const all = ["A", "B", "C", "D", "E", "F"].map((id) =>
      series(id, "cash_difference", [id === "F" ? 250000 : 500]),
    );
    const out = detectPeerAnomalies(all);
    expect(out.map((a) => a.branchId)).toEqual(["F"]);
    expect(out[0].explanation).toContain("₹2,50,000.00");
  });

  it("needs minPeers branches", () => {
    const all = ["A", "B", "F"].map((id) =>
      series(id, "cash_difference", [id === "F" ? 250000 : 500]),
    );
    expect(detectPeerAnomalies(all)).toEqual([]);
  });
});

describe("isolation forest", () => {
  it("c(n) matches the reference values", () => {
    expect(averagePathLength(1)).toBe(0);
    expect(averagePathLength(2)).toBe(1);
    expect(averagePathLength(256)).toBeCloseTo(10.24, 1);
  });

  it("scores an obvious outlier highest and is deterministic", () => {
    const rng = () => createSeededRng(7);
    const data: number[][] = [];
    const base = createSeededRng(1);
    for (let i = 0; i < 40; i++) data.push([base() * 2, base() * 2]);
    data.push([25, 30]);
    const s1 = isolationForestScores(data, { rng: rng() });
    const s2 = isolationForestScores(data, { rng: rng() });
    expect(s1).toEqual(s2);
    const maxIdx = s1.indexOf(Math.max(...s1));
    expect(maxIdx).toBe(40);
    expect(s1[40]).toBeGreaterThan(0.65);
  });

  it("explains a multivariate outlier by its most deviant features", () => {
    const rows: BranchFeatureRow[] = [];
    const base = createSeededRng(3);
    for (let i = 0; i < 20; i++) {
      rows.push({
        branchId: `B${String(i).padStart(2, "0")}`,
        branchName: `Branch ${i}`,
        features: {
          overdue: Math.round(base() * 3),
          highCritical: Math.round(base() * 2),
        },
      });
    }
    rows.push({
      branchId: "OUT",
      branchName: "Outlier",
      features: { overdue: 40, highCritical: 15 },
    });
    const out = detectMultivariateAnomalies(
      rows,
      createSeededRng(11),
      {},
      {
        overdue: "Compliance overdue",
      },
    );
    expect(out.map((a) => a.branchId)).toContain("OUT");
    const hit = out.find((a) => a.branchId === "OUT")!;
    expect(hit.explanation).toContain("Compliance overdue 40");
  });
});

describe("detectAnomalies", () => {
  it("merges temporal and peer hits on the same point and ranks by strength", () => {
    const all: MetricSeries[] = ["A", "B", "C", "D", "E"].map((id) =>
      series(id, "observations_total", [2, 3, 2, 3, 2]),
    );
    all.push(series("Z", "observations_total", [2, 3, 2, 3, 30]));
    all.push(series("Y", "observations_total", [2, 3, 2, 3, 9]));
    const out = detectAnomalies({ series: all }, createSeededRng(1));
    expect(out[0].branchId).toBe("Z");
    expect(out[0].methods.sort()).toEqual(["peer", "temporal"]);
    for (let i = 1; i < out.length; i++) {
      expect(out[i - 1].strength).toBeGreaterThanOrEqual(out[i].strength);
    }
  });

  it("returns the same ranking for the same seed", () => {
    const rows: BranchFeatureRow[] = Array.from({ length: 12 }, (_, i) => ({
      branchId: `B${i}`,
      branchName: `B${i}`,
      features: { a: i === 11 ? 50 : i % 3 },
    }));
    const a = detectAnomalies(
      { series: [], features: rows },
      createSeededRng(5),
    );
    const b = detectAnomalies(
      { series: [], features: rows },
      createSeededRng(5),
    );
    expect(a).toEqual(b);
  });
});

describe("period helpers", () => {
  it("keys a date by calendar quarter", () => {
    expect(quarterKey(new Date("2026-12-09T00:00:00Z"))).toBe("2026-Q4");
    expect(quarterKey(new Date("2026-01-01T00:00:00Z"))).toBe("2026-Q1");
  });

  it("lists trailing quarters oldest first across a year boundary", () => {
    expect(trailingQuarterKeys(new Date("2026-02-10T00:00:00Z"), 3)).toEqual([
      "2025-Q3",
      "2025-Q4",
      "2026-Q1",
    ]);
  });

  it("finds the start of an earlier quarter", () => {
    expect(
      quarterStart(new Date("2026-02-10T00:00:00Z"), 2).toISOString(),
    ).toBe("2025-07-01T00:00:00.000Z");
  });
});

describe("cross-method ranking", () => {
  it("skips the forest below forestMinRows", () => {
    const rows: BranchFeatureRow[] = Array.from({ length: 6 }, (_, i) => ({
      branchId: `B${i}`,
      branchName: `B${i}`,
      features: { a: i === 5 ? 50 : 0 },
    }));
    expect(detectMultivariateAnomalies(rows, createSeededRng(1))).toEqual([]);
  });

  it("puts a forest hit at the threshold on the same 0.5 footing as z", () => {
    const rows: BranchFeatureRow[] = Array.from({ length: 12 }, (_, i) => ({
      branchId: `B${i}`,
      branchName: `B${i}`,
      features: { a: i === 11 ? 50 : i % 3 },
    }));
    const hits = detectMultivariateAnomalies(rows, createSeededRng(2));
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(h.strength).toBeGreaterThanOrEqual(0.5);
      expect(h.strength).toBeLessThanOrEqual(1);
    }
  });
});
