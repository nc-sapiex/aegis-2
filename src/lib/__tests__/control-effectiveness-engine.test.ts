import { describe, expect, it } from "vitest";
import {
  computeControlEffectiveness,
  heatmapCell,
  normalizeConclusion,
  periodKey,
  trendOf,
  type ControlTestResult,
} from "../control-effectiveness-engine";

function r(
  overrides: Partial<ControlTestResult> & { result: string | null },
): ControlTestResult {
  return {
    controlId: "c1",
    controlCode: "CASH-CTL-001",
    processArea: "CASH_OPS",
    isKeyControl: false,
    branchId: "b1",
    branchName: "Pune Main",
    testedAt: new Date("2026-04-15T00:00:00Z"),
    ...overrides,
  };
}

describe("normalizeConclusion", () => {
  it("maps legacy PARTIALLY_EFFECTIVE to INEFFECTIVE", () => {
    expect(normalizeConclusion("PARTIALLY_EFFECTIVE")).toBe("INEFFECTIVE");
  });
  it("returns null for no or unknown result", () => {
    expect(normalizeConclusion(null)).toBeNull();
    expect(normalizeConclusion("MAYBE")).toBeNull();
  });
});

describe("periodKey", () => {
  it("buckets by UTC month and quarter", () => {
    const d = new Date("2026-11-30T23:30:00Z");
    expect(periodKey(d, "month")).toBe("2026-11");
    expect(periodKey(d, "quarter")).toBe("2026-Q4");
    expect(periodKey(new Date("2026-01-01T00:00:00Z"), "quarter")).toBe(
      "2026-Q1",
    );
  });
});

describe("computeControlEffectiveness", () => {
  it("returns null pass rates, not 0 or NaN, with no tested rows", () => {
    const s = computeControlEffectiveness([]);
    expect(s.overall.passRate).toBeNull();
    expect(s.byControl).toEqual([]);
    expect(s.trend).toBe("insufficient");
  });

  it("keeps NOT_TESTED out of the denominator and skips unconcluded rows", () => {
    const s = computeControlEffectiveness([
      r({ result: "EFFECTIVE" }),
      r({ result: "INEFFECTIVE" }),
      r({ result: "NOT_TESTED" }),
      r({ result: null }),
    ]);
    expect(s.overall).toEqual({
      effective: 1,
      ineffective: 1,
      notTested: 1,
      passRate: 0.5,
    });
  });

  it("a control with only NOT_TESTED results has a null rate and sorts last", () => {
    const s = computeControlEffectiveness([
      r({ controlId: "c2", controlCode: "A-1", result: "NOT_TESTED" }),
      r({ controlId: "c1", controlCode: "B-1", result: "EFFECTIVE" }),
      r({ controlId: "c3", controlCode: "C-1", result: "INEFFECTIVE" }),
    ]);
    expect(s.byControl.map((c) => c.controlCode)).toEqual([
      "C-1",
      "B-1",
      "A-1",
    ]);
    expect(s.byControl[2].passRate).toBeNull();
  });

  it("groups by area and branch and fills the heatmap", () => {
    const s = computeControlEffectiveness([
      r({ processArea: "CASH_OPS", branchId: "b1", result: "EFFECTIVE" }),
      r({
        processArea: "CASH_OPS",
        branchId: "b2",
        branchName: "Nashik",
        result: "INEFFECTIVE",
      }),
      r({ processArea: "LENDING", branchId: "b1", result: "EFFECTIVE" }),
      r({
        processArea: "LENDING",
        branchId: null,
        branchName: null,
        result: "EFFECTIVE",
      }),
    ]);
    expect(s.byArea.map((a) => [a.key, a.passRate])).toEqual([
      ["CASH_OPS", 0.5],
      ["LENDING", 1],
    ]);
    expect(s.byBranch.map((b) => b.label)).toEqual([
      "Nashik",
      "No branch",
      "Pune Main",
    ]);
    expect(heatmapCell(s, "CASH_OPS", "b2")?.passRate).toBe(0);
    expect(heatmapCell(s, "LENDING", "b2")).toBeUndefined();
  });

  it("orders periods and reads the trend from the last two rated periods", () => {
    const s = computeControlEffectiveness(
      [
        r({
          testedAt: new Date("2026-02-01T00:00:00Z"),
          result: "INEFFECTIVE",
        }),
        r({ testedAt: new Date("2026-02-02T00:00:00Z"), result: "EFFECTIVE" }),
        r({ testedAt: new Date("2026-05-01T00:00:00Z"), result: "EFFECTIVE" }),
        r({ testedAt: null, result: "EFFECTIVE" }),
      ],
      { granularity: "quarter" },
    );
    expect(s.byPeriod.map((p) => [p.period, p.passRate])).toEqual([
      ["2026-Q1", 0.5],
      ["2026-Q2", 1],
    ]);
    expect(s.trend).toBe("improving");
    // the undated row still counts overall
    expect(s.overall.effective).toBe(3);
  });
});

describe("trendOf", () => {
  const p = (period: string, passRate: number | null) => ({
    period,
    passRate,
    effective: 0,
    ineffective: 0,
    notTested: 0,
  });
  it("detects degrading and stable movement", () => {
    expect(trendOf([p("a", 0.9), p("b", 0.7)])).toBe("degrading");
    expect(trendOf([p("a", 0.8), p("b", 0.82)])).toBe("stable");
  });
  it("ignores periods with no tested rows", () => {
    expect(trendOf([p("a", 0.5), p("b", null), p("c", 0.9)])).toBe("improving");
    expect(trendOf([p("a", null), p("b", 0.9)])).toBe("insufficient");
  });
});
