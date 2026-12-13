import { describe, it, expect } from "vitest";
import {
  branchRiskRating,
  computeGroupScores,
  computeRamMatrix,
  deriveRiskTrend,
  needsMatrixRecompute,
  planningRank,
  ratingFrequency,
  riskRatingLabel,
  RISK_MATRIX,
  savedGroupScores,
  type RamGroupScoreInput,
  type RiskLevel,
  type RiskRating,
} from "@/lib/ram-risk-matrix";

/** One business and one control parameter at equal weight. */
function scores(business: number, control: number): RamGroupScoreInput[] {
  return [
    {
      paramCode: "BR-01",
      category: "BUSINESS_RISK",
      score: business,
      weight: 0.5,
    },
    {
      paramCode: "CR-01",
      category: "CONTROL_RISK",
      score: control,
      weight: 0.5,
    },
  ];
}

describe("RISK_MATRIX", () => {
  const cells: [RiskLevel, RiskLevel, RiskRating][] = [
    ["HIGH", "LOW", "HIGH"],
    ["HIGH", "MEDIUM", "VERY_HIGH"],
    ["HIGH", "HIGH", "EXTREMELY_HIGH"],
    ["MEDIUM", "LOW", "MEDIUM"],
    ["MEDIUM", "MEDIUM", "HIGH"],
    ["MEDIUM", "HIGH", "VERY_HIGH"],
    ["LOW", "LOW", "LOW"],
    ["LOW", "MEDIUM", "MEDIUM"],
    ["LOW", "HIGH", "HIGH"],
  ];
  it.each(cells)("business %s × control %s is %s", (b, c, rating) => {
    expect(RISK_MATRIX[b][c]).toBe(rating);
  });
});

describe("computeGroupScores", () => {
  it("averages each group by its own weight, not the total", () => {
    // Ten business and nine control parameters at 0.0556, as seeded. Summing
    // score × weight alone would report 2.22 and 1.50 here.
    const seeded: RamGroupScoreInput[] = [
      ...Array.from({ length: 10 }, (_, i) => ({
        paramCode: `BR-${i}`,
        category: "BUSINESS_RISK",
        score: 4,
        weight: 0.0556,
      })),
      ...Array.from({ length: 9 }, (_, i) => ({
        paramCode: `CR-${i}`,
        category: "CONTROL_RISK",
        score: 3,
        weight: 0.0556,
      })),
    ];
    expect(computeGroupScores(seeded)).toEqual({
      businessRiskScore: 4,
      controlRiskScore: 3,
    });
  });

  it("refuses when a group has no weighted parameter", () => {
    expect(() => computeGroupScores([scores(3, 3)[0]])).toThrow(
      "The risk matrix needs at least one active control risk parameter.",
    );
    expect(() => computeGroupScores([scores(3, 3)[1]])).toThrow(
      "The risk matrix needs at least one active business risk parameter.",
    );
  });

  it("refuses a parameter that belongs to neither group", () => {
    expect(() =>
      computeGroupScores([
        ...scores(3, 3),
        { paramCode: "XX-01", category: "OTHER", score: 5, weight: 0.5 },
      ]),
    ).toThrow("Parameter XX-01 is not marked as business or control risk.");
  });
});

describe("computeRamMatrix", () => {
  it("rates low business with high control risk HIGH, where the average reads Medium", () => {
    const r = computeRamMatrix({ scores: scores(1.5, 4.5) });
    expect(r.compositeScore).toBe(3);
    expect(r.businessRiskLevel).toBe("LOW");
    expect(r.controlRiskLevel).toBe("HIGH");
    expect(r.rating).toBe("HIGH");
    expect(r.auditFrequency).toBe(12);
  });

  it.each([
    [2.49, "LOW"],
    [2.5, "MEDIUM"],
    [3.5, "MEDIUM"],
    [3.51, "HIGH"],
  ])("a score of %s is %s", (score, level) => {
    const r = computeRamMatrix({ scores: scores(score, score) });
    expect(r.businessRiskLevel).toBe(level);
    expect(r.controlRiskLevel).toBe(level);
  });

  it("applies the repeat uplift to the control score only", () => {
    const r = computeRamMatrix({
      scores: scores(2, 2),
      repeatFindingCount: 3,
    });
    expect(r.businessRiskScore).toBe(2);
    expect(r.rawControlRiskScore).toBe(2);
    expect(r.controlRiskScore).toBe(3);
    expect(r.repeatUpliftApplied).toBe(true);
    expect(r.rawCompositeScore).toBe(2);
    expect(r.compositeScore).toBe(2.5);
    expect(r.rating).toBe("MEDIUM");
  });

  it("caps the uplifted control score at 5", () => {
    const r = computeRamMatrix({
      scores: scores(2, 4),
      repeatFindingCount: 1,
    });
    expect(r.controlRiskScore).toBe(5);
  });

  it("has no trend without an earlier assessment", () => {
    const r = computeRamMatrix({ scores: scores(3, 3) });
    expect(r.businessRiskTrend).toBeNull();
    expect(r.controlRiskTrend).toBeNull();
    expect(r.trendComparedToYear).toBeNull();
  });

  it("trends each risk on its own against the earlier assessment", () => {
    const r = computeRamMatrix({
      scores: scores(3, 3),
      previous: {
        assessmentYear: "2024-25",
        businessRiskScore: 3.5,
        controlRiskScore: 2.5,
      },
    });
    expect(r.businessRiskTrend).toBe("DECREASING");
    expect(r.controlRiskTrend).toBe("INCREASING");
    expect(r.trendComparedToYear).toBe("2024-25");
  });
});

describe("deriveRiskTrend", () => {
  it.each([
    [3.24, 3, "STABLE"],
    [3.25, 3, "INCREASING"],
    [2.76, 3, "STABLE"],
    [2.75, 3, "DECREASING"],
    [2.55, 2.3, "INCREASING"], // 0.25 exactly, despite float subtraction
    [2.3, 2.55, "DECREASING"],
  ])("%s after %s is %s", (current, previous, trend) => {
    expect(deriveRiskTrend(current, previous)).toBe(trend);
  });

  it("is null with nothing to compare", () => {
    expect(deriveRiskTrend(3, null)).toBeNull();
  });
});

describe("ratingFrequency", () => {
  it("is 24, 18, then 12 months for HIGH and above", () => {
    expect(ratingFrequency("LOW")).toBe(24);
    expect(ratingFrequency("MEDIUM")).toBe(18);
    expect(ratingFrequency("HIGH")).toBe(12);
    expect(ratingFrequency("VERY_HIGH")).toBe(12);
    expect(ratingFrequency("EXTREMELY_HIGH")).toBe(12);
  });
});

describe("branchRiskRating", () => {
  it("uses the stored rating over the cached score", () => {
    expect(branchRiskRating({ ramRating: "VERY_HIGH", ramScore: 2 })).toBe(
      "VERY_HIGH",
    );
  });

  it("falls back to the score for a branch rated before the matrix", () => {
    expect(branchRiskRating({ ramRating: null, ramScore: 3.6 })).toBe("HIGH");
    expect(branchRiskRating({ ramRating: null, ramScore: 3.5 })).toBe("MEDIUM");
    expect(branchRiskRating({ ramRating: null, ramScore: 2 })).toBe("LOW");
  });

  it("is LOW for a branch never assessed", () => {
    expect(branchRiskRating({ ramRating: null, ramScore: null })).toBe("LOW");
  });
});

describe("planningRank", () => {
  it("orders the five ratings", () => {
    const ranks = (
      ["LOW", "MEDIUM", "HIGH", "VERY_HIGH", "EXTREMELY_HIGH"] as const
    ).map((r) => planningRank(r, false));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(5);
  });

  it("ranks VERY_HIGH with a rising risk alongside EXTREMELY_HIGH only", () => {
    expect(planningRank("VERY_HIGH", true)).toBe(
      planningRank("EXTREMELY_HIGH", false),
    );
    expect(planningRank("HIGH", true)).toBe(planningRank("HIGH", false));
  });
});

describe("savedGroupScores", () => {
  const param = (code: string, category: string, score: string) => ({
    score,
    paramConfig: { code, category, weight: "0.0556" },
  });
  const saved = [
    param("BR-01", "BUSINESS_RISK", "4.00"),
    param("CR-01", "CONTROL_RISK", "3.00"),
  ];

  it("uses the stored scores when there are any", () => {
    expect(
      savedGroupScores({
        businessRiskScore: "1.50",
        controlRiskScore: "4.50",
        repeatUpliftApplied: true,
        scores: saved,
      }),
    ).toEqual({ businessRiskScore: 1.5, controlRiskScore: 4.5 });
  });

  it("works them out for an older assessment, on the full 1-5 scale", () => {
    const older = {
      businessRiskScore: null,
      controlRiskScore: null,
      scores: saved,
    };
    expect(savedGroupScores({ ...older, repeatUpliftApplied: false })).toEqual({
      businessRiskScore: 4,
      controlRiskScore: 3,
    });
    expect(savedGroupScores({ ...older, repeatUpliftApplied: true })).toEqual({
      businessRiskScore: 4,
      controlRiskScore: 4.5,
    });
  });

  it("is null when an older assessment has no usable scores", () => {
    expect(
      savedGroupScores({
        businessRiskScore: null,
        controlRiskScore: null,
        repeatUpliftApplied: false,
        scores: [],
      }),
    ).toBeNull();
  });
});

describe("riskRatingLabel", () => {
  it("never shows the stored code", () => {
    expect(riskRatingLabel("VERY_HIGH")).toBe("Very High");
    expect(riskRatingLabel("EXTREMELY_HIGH")).toBe("Extremely High");
    expect(riskRatingLabel(null)).toBe("—");
  });
});

describe("needsMatrixRecompute", () => {
  const before = { businessRiskLevel: null, controlRiskLevel: null };
  const after = { businessRiskLevel: "LOW", controlRiskLevel: "HIGH" };

  it("is true only for a computed assessment with no matrix levels", () => {
    expect(needsMatrixRecompute({ status: "COMPUTED", ...before })).toBe(true);
    expect(needsMatrixRecompute({ status: "COMPUTED", ...after })).toBe(false);
    expect(needsMatrixRecompute({ status: "DRAFT", ...before })).toBe(false);
    expect(needsMatrixRecompute({ status: "APPROVED", ...before })).toBe(false);
  });
});
