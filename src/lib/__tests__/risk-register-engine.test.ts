import { describe, expect, it } from "vitest";
import {
  computeEntityRisk,
  computeInherentScore,
  computeKriStatus,
  computeResidualScore,
  derivePlanInput,
  isNewBreach,
  scoreRisk,
  simulateWhatIf,
  validateKriThresholds,
  type SimulationEntity,
} from "../risk-register-engine";

describe("inherent and residual scoring", () => {
  it("keeps the 1–5 scale at both corners", () => {
    expect(computeInherentScore(1, 1)).toBe(1);
    expect(computeInherentScore(5, 5)).toBe(5);
  });

  it("is the geometric mean of likelihood and impact", () => {
    expect(computeInherentScore(4, 5)).toBe(4.47);
    expect(computeInherentScore(2, 3)).toBe(2.45);
  });

  it("rejects ratings off the 1–5 integer scale", () => {
    expect(() => computeInherentScore(0, 3)).toThrow(RangeError);
    expect(() => computeInherentScore(3, 6)).toThrow(RangeError);
    expect(() => computeInherentScore(2.5, 3)).toThrow(RangeError);
  });

  it("applies the control multiplier and floors at 1", () => {
    expect(computeResidualScore(5, "STRONG")).toBe(2);
    expect(computeResidualScore(5, "ADEQUATE")).toBe(3);
    expect(computeResidualScore(5, "WEAK")).toBe(4.25);
    expect(computeResidualScore(5, "NON_EXISTENT")).toBe(5);
    expect(computeResidualScore(1.41, "STRONG")).toBe(1);
  });

  it("scoreRisk returns all three stored values", () => {
    expect(
      scoreRisk({ likelihood: 4, impact: 4, controlEffectiveness: "WEAK" }),
    ).toEqual({ inherentScore: 4, controlScore: 0.85, residualScore: 3.4 });
  });
});

describe("KRI breach status", () => {
  const npa = {
    thresholdLow: 5,
    thresholdHigh: 8,
    direction: "HIGHER_IS_WORSE" as const,
  };
  const crar = {
    thresholdLow: 9,
    thresholdHigh: 12,
    direction: "LOWER_IS_WORSE" as const,
  };

  it("higher-is-worse: normal, warning, breach at the band edges", () => {
    expect(computeKriStatus(4.99, npa)).toBe("NORMAL");
    expect(computeKriStatus(5, npa)).toBe("WARNING");
    expect(computeKriStatus(7.99, npa)).toBe("WARNING");
    expect(computeKriStatus(8, npa)).toBe("BREACH");
  });

  it("lower-is-worse: normal, warning, breach at the band edges", () => {
    expect(computeKriStatus(12.01, crar)).toBe("NORMAL");
    expect(computeKriStatus(12, crar)).toBe("WARNING");
    expect(computeKriStatus(9.01, crar)).toBe("WARNING");
    expect(computeKriStatus(9, crar)).toBe("BREACH");
  });

  it("a missing value or threshold never raises a level", () => {
    expect(computeKriStatus(null, npa)).toBe("NORMAL");
    expect(
      computeKriStatus(100, {
        ...npa,
        thresholdHigh: null,
        thresholdLow: null,
      }),
    ).toBe("NORMAL");
    expect(computeKriStatus(100, { ...npa, thresholdHigh: null })).toBe(
      "WARNING",
    );
  });

  it("validates the band order", () => {
    expect(
      validateKriThresholds({ thresholdLow: 8, thresholdHigh: 5 }),
    ).toMatch(/must not exceed/);
    expect(validateKriThresholds({ thresholdLow: 5, thresholdHigh: 8 })).toBe(
      null,
    );
    expect(
      validateKriThresholds({ thresholdLow: null, thresholdHigh: 5 }),
    ).toBe(null);
  });

  it("flags only a transition into breach", () => {
    expect(isNewBreach("WARNING", "BREACH")).toBe(true);
    expect(isNewBreach("NORMAL", "BREACH")).toBe(true);
    expect(isNewBreach("BREACH", "BREACH")).toBe(false);
    expect(isNewBreach("NORMAL", "WARNING")).toBe(false);
  });
});

describe("entity composite risk", () => {
  it("is NONE with no base and no live risks", () => {
    expect(computeEntityRisk({ baseScore: null, risks: [] })).toEqual({
      compositeScore: null,
      registerScore: null,
      kriUplift: 0,
      driver: "NONE",
    });
  });

  it("takes the worst live residual plus KRI uplift", () => {
    const r = computeEntityRisk({
      baseScore: 2,
      risks: [
        { residualScore: 3, status: "OPEN", kriStatuses: ["BREACH"] },
        { residualScore: 2, status: "ACCEPTED", kriStatuses: ["WARNING"] },
      ],
    });
    expect(r).toEqual({
      compositeScore: 3.75,
      registerScore: 3.75,
      kriUplift: 0.75,
      driver: "REGISTER",
    });
  });

  it("ignores mitigated and closed risks", () => {
    const r = computeEntityRisk({
      baseScore: null,
      risks: [
        { residualScore: 5, status: "CLOSED", kriStatuses: ["BREACH"] },
        { residualScore: 4, status: "MITIGATED", kriStatuses: [] },
      ],
    });
    expect(r.compositeScore).toBe(null);
  });

  it("caps KRI uplift and the scale", () => {
    const r = computeEntityRisk({
      baseScore: null,
      risks: [
        {
          residualScore: 4.5,
          status: "OPEN",
          kriStatuses: ["BREACH", "BREACH", "BREACH"],
        },
      ],
    });
    expect(r.kriUplift).toBe(1);
    expect(r.compositeScore).toBe(5);
  });

  it("keeps the base score when it is worse than the register", () => {
    const r = computeEntityRisk({
      baseScore: 4.2,
      risks: [{ residualScore: 2, status: "OPEN", kriStatuses: [] }],
    });
    expect(r.driver).toBe("BASE");
    expect(r.compositeScore).toBe(4.2);
  });
});

describe("plan inputs", () => {
  it("maps composite to priority and RBIA frequency", () => {
    expect(derivePlanInput(4)).toMatchObject({
      priority: "HIGH",
      frequencyMonths: 12,
      auditsPerYear: 1,
    });
    expect(derivePlanInput(3)).toMatchObject({
      priority: "MEDIUM",
      frequencyMonths: 18,
      auditsPerYear: 0.67,
    });
    expect(derivePlanInput(1.5)).toMatchObject({
      priority: "LOW",
      frequencyMonths: 24,
    });
    expect(derivePlanInput(null)).toMatchObject({
      priority: "LOW",
      frequencyMonths: 24,
    });
  });
});

describe("what-if simulation", () => {
  const entities: SimulationEntity[] = [
    {
      id: "e1",
      name: "Fort Main",
      baseScore: 2,
      risks: [
        {
          id: "r1",
          likelihood: 3,
          impact: 3,
          controlEffectiveness: "ADEQUATE",
          status: "OPEN",
          kriStatuses: [],
        },
      ],
    },
    { id: "e2", name: "Treasury", baseScore: 3, risks: [] },
  ];

  it("an empty scenario changes nothing", () => {
    const { rows, summary } = simulateWhatIf(entities, {});
    expect(rows.every((r) => !r.changed)).toBe(true);
    expect(summary).toEqual({
      entitiesChanged: 0,
      newlyHighPriority: 0,
      additionalAuditsPerYear: 0,
    });
  });

  it("weakened controls raise frequency and count extra audits", () => {
    const { rows, summary } = simulateWhatIf(entities, {
      riskOverrides: {
        r1: { likelihood: 5, impact: 5, controlEffectiveness: "NON_EXISTENT" },
      },
    });
    expect(rows[0].original.frequencyMonths).toBe(24);
    expect(rows[0].simulated.frequencyMonths).toBe(12);
    expect(rows[0].changed).toBe(true);
    expect(summary.entitiesChanged).toBe(1);
    expect(summary.newlyHighPriority).toBe(1);
    expect(summary.additionalAuditsPerYear).toBe(0.5);
  });

  it("an entity uplift worsens the composite by the percentage", () => {
    const { rows } = simulateWhatIf(entities, {
      entityUpliftPct: { e2: 20 },
    });
    expect(rows[1].simulated.compositeScore).toBe(3.6);
    expect(rows[1].simulated.priority).toBe("HIGH");
  });

  it("does not uplift an entity with no score", () => {
    const { rows } = simulateWhatIf(
      [{ id: "e3", name: "New vendor", baseScore: null, risks: [] }],
      { entityUpliftPct: { e3: 50 } },
    );
    expect(rows[0].simulated.compositeScore).toBe(null);
    expect(rows[0].changed).toBe(false);
  });
});
