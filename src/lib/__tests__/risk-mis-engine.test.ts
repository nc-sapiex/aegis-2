import { describe, expect, it } from "vitest";
import {
  RISK_DASHBOARDS,
  RISK_METRICS,
  buildQuarterSeries,
  crarMinimum,
  evaluateDashboards,
  evaluateRiskMetric,
  getRiskMetric,
  parseQuarterParam,
  quarterFromOrdinal,
  quarterLabel,
  quarterOfDate,
  quarterOrdinal,
  quarterParam,
  ragAgainstLimit,
  validateRiskMetricValue,
  valuesForQuarter,
} from "../risk-mis-engine";

const tier1 = { tier: "TIER_1" as const };
const tier3 = { tier: "TIER_3" as const };

describe("catalogue", () => {
  it("has unique keys and every dashboard has metrics", () => {
    const keys = RISK_METRICS.map((m) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of RISK_DASHBOARDS) {
      expect(RISK_METRICS.some((m) => m.dashboard === d.id)).toBe(true);
    }
  });

  it("every MIN_OF_KEY rule points at a catalogued key", () => {
    for (const m of RISK_METRICS) {
      if (m.rule?.kind === "MIN_OF_KEY") {
        expect(getRiskMetric(m.rule.limitKey)).toBeDefined();
      }
    }
  });
});

describe("crarMinimum", () => {
  it("is 9% for Tier 1 and 12% for the other tiers (SDD p70)", () => {
    expect(crarMinimum("TIER_1")).toBe(9);
    expect(crarMinimum("TIER_2")).toBe(12);
    expect(crarMinimum("TIER_4")).toBe(12);
  });
});

describe("ragAgainstLimit", () => {
  it("MIN: red below, amber within 10% above, green beyond", () => {
    expect(ragAgainstLimit(8.99, 9, "MIN")).toBe("RED");
    expect(ragAgainstLimit(9, 9, "MIN")).toBe("AMBER");
    expect(ragAgainstLimit(9.89, 9, "MIN")).toBe("AMBER");
    expect(ragAgainstLimit(9.9, 9, "MIN")).toBe("GREEN");
  });
  it("MAX: red above, amber from 90% of the limit", () => {
    expect(ragAgainstLimit(6.01, 6, "MAX")).toBe("RED");
    expect(ragAgainstLimit(6, 6, "MAX")).toBe("AMBER");
    expect(ragAgainstLimit(5.4, 6, "MAX")).toBe("AMBER");
    expect(ragAgainstLimit(5.39, 6, "MAX")).toBe("GREEN");
  });
});

describe("evaluateRiskMetric", () => {
  const crar = getRiskMetric("CRAR_PCT")!;

  it("CRAR of 10.5% passes for Tier 1 and breaches for Tier 3", () => {
    expect(evaluateRiskMetric(crar, { CRAR_PCT: 10.5 }, tier1)).toMatchObject({
      limit: 9,
      direction: "MIN",
      rag: "GREEN",
      regulatory: true,
    });
    expect(evaluateRiskMetric(crar, { CRAR_PCT: 10.5 }, tier3)).toMatchObject({
      limit: 12,
      rag: "RED",
    });
  });

  it("compares net worth with the entered requirement", () => {
    const nw = getRiskMetric("NET_WORTH")!;
    expect(
      evaluateRiskMetric(
        nw,
        { NET_WORTH: 40_00_00_000, NET_WORTH_REQUIRED: 50_00_00_000 },
        tier1,
      ).rag,
    ).toBe("RED");
    expect(evaluateRiskMetric(nw, { NET_WORTH: 1 }, tier1)).toMatchObject({
      limit: null,
      rag: null,
    });
  });

  it("has no RAG without a value or for an unruled metric", () => {
    expect(evaluateRiskMetric(crar, {}, tier1).rag).toBeNull();
    const gnpa = getRiskMetric("GNPA_PCT")!;
    expect(evaluateRiskMetric(gnpa, { GNPA_PCT: 30 }, tier1)).toMatchObject({
      value: 30,
      rag: null,
      direction: null,
    });
  });

  it("marks default (non-regulatory) limits", () => {
    const nnpa = getRiskMetric("NNPA_PCT")!;
    expect(evaluateRiskMetric(nnpa, { NNPA_PCT: 7 }, tier1)).toMatchObject({
      rag: "RED",
      regulatory: false,
    });
  });
});

describe("evaluateDashboards", () => {
  it("rolls each dashboard up to its worst RAG and counts breaches", () => {
    const dashboards = evaluateDashboards(
      { CRAR_PCT: 8, NNPA_PCT: 5.5, LARGEST_BORROWER_PCT_T1: 4 },
      tier1,
    );
    const by = Object.fromEntries(dashboards.map((d) => [d.id, d]));
    expect(dashboards).toHaveLength(6);
    expect(by.CAPITAL).toMatchObject({ rag: "RED", breaches: 1, entered: 1 });
    expect(by.ASSET_QUALITY.rag).toBe("AMBER");
    expect(by.CONCENTRATION.rag).toBe("GREEN");
    expect(by.LIQUIDITY).toMatchObject({ rag: null, entered: 0 });
  });
});

describe("validateRiskMetricValue", () => {
  it("checks per unit", () => {
    expect(validateRiskMetricValue("CRAR_PCT", -2.5)).toBeNull();
    expect(validateRiskMetricValue("CRAR_PCT", 5000)).toMatch(/percentage/);
    expect(validateRiskMetricValue("FRAUD_CASES", 1.5)).toMatch(/whole/);
    expect(validateRiskMetricValue("FRAUD_CASES", 3)).toBeNull();
    expect(validateRiskMetricValue("MODIFIED_DURATION", -1)).toMatch(/years/);
    expect(validateRiskMetricValue("NOPE", 1)).toMatch(/Unknown/);
    expect(validateRiskMetricValue("NET_WORTH", Number.NaN)).toMatch(/number/);
  });
});

describe("quarters", () => {
  it("parses and prints the URL form", () => {
    expect(parseQuarterParam("2026-Q3")).toEqual({
      fiscalYear: 2026,
      quarter: "Q3_OCT_DEC",
    });
    expect(parseQuarterParam("2026-Q5")).toBeNull();
    expect(parseQuarterParam(undefined)).toBeNull();
    expect(quarterParam({ fiscalYear: 2026, quarter: "Q4_JAN_MAR" })).toBe(
      "2026-Q4",
    );
    expect(quarterLabel({ fiscalYear: 2026, quarter: "Q1_APR_JUN" })).toBe(
      "Q1 FY 2026-27",
    );
  });

  it("maps calendar dates to Indian fiscal quarters", () => {
    expect(quarterOfDate(new Date(2026, 11, 9))).toEqual({
      fiscalYear: 2026,
      quarter: "Q3_OCT_DEC",
    });
    expect(quarterOfDate(new Date(2027, 1, 1))).toEqual({
      fiscalYear: 2026,
      quarter: "Q4_JAN_MAR",
    });
    expect(quarterOfDate(new Date(2026, 3, 1)).quarter).toBe("Q1_APR_JUN");
  });

  it("ordinals round-trip across fiscal years", () => {
    const ref = { fiscalYear: 2026, quarter: "Q4_JAN_MAR" as const };
    expect(quarterFromOrdinal(quarterOrdinal(ref))).toEqual(ref);
    expect(quarterFromOrdinal(quarterOrdinal(ref) + 1)).toEqual({
      fiscalYear: 2027,
      quarter: "Q1_APR_JUN",
    });
  });
});

describe("series", () => {
  const rows = [
    {
      fiscalYear: 2026,
      quarter: "Q1_APR_JUN" as const,
      metricKey: "CRAR_PCT",
      value: 11,
    },
    {
      fiscalYear: 2026,
      quarter: "Q3_OCT_DEC" as const,
      metricKey: "CRAR_PCT",
      value: 12,
    },
    {
      fiscalYear: 2026,
      quarter: "Q3_OCT_DEC" as const,
      metricKey: "GNPA_PCT",
      value: 4,
    },
  ];

  it("valuesForQuarter picks one quarter", () => {
    expect(
      valuesForQuarter(rows, { fiscalYear: 2026, quarter: "Q3_OCT_DEC" }),
    ).toEqual({ CRAR_PCT: 12, GNPA_PCT: 4 });
  });

  it("buildQuarterSeries fills gaps with null, oldest first", () => {
    const s = buildQuarterSeries(
      rows,
      ["CRAR_PCT"],
      { fiscalYear: 2026, quarter: "Q3_OCT_DEC" },
      4,
    );
    expect(s.map((p) => p.period)).toEqual([
      "Q4 2025-26",
      "Q1 2026-27",
      "Q2 2026-27",
      "Q3 2026-27",
    ]);
    expect(s.map((p) => p.CRAR_PCT)).toEqual([null, 11, null, 12]);
  });
});
