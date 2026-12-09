import { describe, expect, it } from "vitest";
import {
  predictBranchRisk,
  rankBranchRisk,
  sigmoid,
  transformFeature,
  type BranchRiskFeatures,
} from "@/lib/branch-risk-engine";
import { BRANCH_RISK_MODEL } from "@/lib/branch-risk-model";

const base: BranchRiskFeatures = {
  branchId: "b1",
  branchName: "Andheri",
  priorRating: "VERY_GOOD",
  repeatFindings: 0,
  overdueCompliance: 0,
  ramComposite: 1.5,
};

describe("branch risk engine", () => {
  it("sigmoid is 0.5 at zero and symmetric", () => {
    expect(sigmoid(0)).toBe(0.5);
    expect(sigmoid(2) + sigmoid(-2)).toBeCloseTo(1, 12);
  });

  it("transforms features onto the model scale", () => {
    expect(transformFeature("priorRating", base)).toBe(0);
    expect(
      transformFeature("priorRating", { ...base, priorRating: "POOR" }),
    ).toBe(1);
    expect(
      transformFeature("priorRating", { ...base, priorRating: "X" }),
    ).toBeNull();
    expect(
      transformFeature("overdueCompliance", { ...base, overdueCompliance: 3 }),
    ).toBeCloseTo(Math.log(4), 12);
    expect(transformFeature("ramComposite", { ...base, ramComposite: 7 })).toBe(
      1,
    );
  });

  it("computes p = sigmoid(intercept + Σ β·x) with the configured coefficients", () => {
    const f = {
      ...base,
      priorRating: "SATISFACTORY",
      repeatFindings: 2,
      overdueCompliance: 3,
      ramComposite: 2.5,
    };
    const m = BRANCH_RISK_MODEL;
    const z =
      m.intercept +
      m.coefficients.priorRating * 0.5 +
      m.coefficients.repeatFindings * Math.log(3) +
      m.coefficients.overdueCompliance * Math.log(4) +
      m.coefficients.ramComposite * 0.5;
    const p = predictBranchRisk(f);
    expect(p.logOdds).toBeCloseTo(z, 12);
    expect(p.probability).toBeCloseTo(sigmoid(z), 12);
    expect(p.modelVersion).toBe(m.version);
  });

  it("a clean branch is Low and a poor one with overdue items is High", () => {
    expect(predictBranchRisk(base).band).toBe("Low");
    const bad = predictBranchRisk({
      ...base,
      priorRating: "POOR",
      repeatFindings: 6,
      overdueCompliance: 12,
      ramComposite: 4.2,
    });
    expect(bad.band).toBe("High");
    expect(bad.probability).toBeGreaterThan(0.95);
  });

  it("explains the prediction by contribution, largest first", () => {
    const p = predictBranchRisk({
      ...base,
      overdueCompliance: 20,
      priorRating: "GOOD",
    });
    expect(p.contributions[0].feature).toBe("overdueCompliance");
    for (let i = 1; i < p.contributions.length; i++) {
      expect(p.contributions[i - 1].contribution).toBeGreaterThanOrEqual(
        p.contributions[i].contribution,
      );
    }
    expect(p.explanation).toContain("overdue compliance items 20");
  });

  it("imputes missing features and says so", () => {
    const p = predictBranchRisk({
      ...base,
      priorRating: null,
      ramComposite: null,
    });
    const rating = p.contributions.find((c) => c.feature === "priorRating")!;
    expect(rating.imputed).toBe(true);
    expect(rating.value).toBe(BRANCH_RISK_MODEL.imputed.priorRating);
    expect(p.explanation).toContain("(assumed)");
  });

  it("ranks branches by probability, highest first, ties by name", () => {
    const ranked = rankBranchRisk([
      { ...base, branchId: "b", branchName: "B" },
      { ...base, branchId: "c", branchName: "C", priorRating: "POOR" },
      { ...base, branchId: "a", branchName: "A" },
    ]);
    expect(ranked.map((r) => r.branchId)).toEqual(["c", "a", "b"]);
  });
});
