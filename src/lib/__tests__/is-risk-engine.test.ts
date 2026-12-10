import { describe, it, expect } from "vitest";
import {
  bandForScore,
  evaluateDrill,
  isDrillOverdue,
  monthsBetween,
  nextIsAuditDue,
  scoreApplication,
  scoreVendor,
  type ApplicationRiskInput,
  type VendorRiskInput,
} from "../is-risk-engine";

const asOf = new Date("2026-12-09T00:00:00Z");

function app(over: Partial<ApplicationRiskInput> = {}): ApplicationRiskInput {
  return {
    criticality: "LOW",
    dataClassification: "PUBLIC",
    hostingType: "ON_PREMISE",
    internetFacing: false,
    hasVendor: false,
    visitorialRights: false,
    lastIsAuditDate: new Date("2026-10-01T00:00:00Z"),
    lastDrTestDate: new Date("2026-11-01T00:00:00Z"),
    openExceptions: 0,
    asOf,
    ...over,
  };
}

describe("monthsBetween", () => {
  it("counts whole months and floors partial ones", () => {
    expect(
      monthsBetween(
        new Date("2025-12-09T00:00:00Z"),
        new Date("2026-12-09T00:00:00Z"),
      ),
    ).toBe(12);
    expect(
      monthsBetween(
        new Date("2025-12-10T00:00:00Z"),
        new Date("2026-12-09T00:00:00Z"),
      ),
    ).toBe(11);
  });
});

describe("scoreApplication", () => {
  it("scores a well-controlled low-criticality app low", () => {
    const result = scoreApplication(app());
    expect(result.score).toBe(8);
    expect(result.band).toBe("LOW");
    expect(result.factors).toEqual([{ label: "Criticality low", points: 8 }]);
  });

  it("scores an internet-facing CBS-like app with gaps as critical", () => {
    const result = scoreApplication(
      app({
        criticality: "CRITICAL",
        dataClassification: "RESTRICTED",
        hostingType: "MANAGED_SERVICE",
        internetFacing: true,
        hasVendor: true,
        visitorialRights: false,
        lastIsAuditDate: null,
        lastDrTestDate: null,
      }),
    );
    // 40 + 15 + 10 + 5 + 5 + 10 + 10 = 95
    expect(result.score).toBe(95);
    expect(result.band).toBe("CRITICAL");
  });

  it("caps the score at 100", () => {
    const result = scoreApplication(
      app({
        criticality: "CRITICAL",
        dataClassification: "RESTRICTED",
        hostingType: "CLOUD",
        internetFacing: true,
        hasVendor: true,
        lastIsAuditDate: null,
        lastDrTestDate: null,
        openExceptions: 9,
      }),
    );
    expect(result.score).toBe(100);
  });

  it("flags an overdue IS audit by criticality interval", () => {
    const lastAudit = new Date("2025-10-01T00:00:00Z"); // 14 months ago
    const high = scoreApplication(
      app({ criticality: "HIGH", lastIsAuditDate: lastAudit }),
    );
    expect(high.factors.map((f) => f.label)).toContain("IS audit overdue");
    const medium = scoreApplication(
      app({ criticality: "MEDIUM", lastIsAuditDate: lastAudit }),
    );
    expect(medium.factors.map((f) => f.label)).toContain(
      "IS audit due within the cycle",
    );
  });

  it("weights stale DR heavier for critical apps", () => {
    const stale = new Date("2025-06-01T00:00:00Z");
    const critical = scoreApplication(
      app({ criticality: "CRITICAL", lastDrTestDate: stale }),
    );
    const low = scoreApplication(
      app({ criticality: "LOW", lastDrTestDate: stale }),
    );
    const pts = (r: typeof critical) =>
      r.factors.find((f) => f.label === "DR test older than 12 months")?.points;
    expect(pts(critical)).toBe(8);
    expect(pts(low)).toBe(3);
  });

  it("treats unknown data classification as confidential", () => {
    const result = scoreApplication(app({ dataClassification: null }));
    expect(result.factors).toContainEqual({
      label: "Data classification not recorded",
      points: 10,
    });
  });

  it("adds two points per open exception, capped at ten", () => {
    expect(
      scoreApplication(app({ openExceptions: 2 })).factors.at(-1)?.points,
    ).toBe(4);
    expect(
      scoreApplication(app({ openExceptions: 8 })).factors.at(-1)?.points,
    ).toBe(10);
  });
});

describe("bandForScore", () => {
  it("bands at 75 / 55 / 35", () => {
    expect(bandForScore(75)).toBe("CRITICAL");
    expect(bandForScore(74)).toBe("HIGH");
    expect(bandForScore(55)).toBe("HIGH");
    expect(bandForScore(35)).toBe("MEDIUM");
    expect(bandForScore(34)).toBe("LOW");
  });
});

describe("nextIsAuditDue", () => {
  it("adds the criticality interval", () => {
    expect(
      nextIsAuditDue("LOW", new Date("2026-01-15T00:00:00Z"))?.toISOString(),
    ).toBe("2029-01-15T00:00:00.000Z");
    expect(nextIsAuditDue("CRITICAL", null)).toBeNull();
  });
});

function vendor(over: Partial<VendorRiskInput> = {}): VendorRiskInput {
  return {
    applicationCriticality: null,
    slaCompliance: 99.5,
    contractEnd: new Date("2028-03-31T00:00:00Z"),
    rightToAudit: true,
    dataLocalised: true,
    exitPlan: true,
    bcpTested: true,
    securityCertified: true,
    subcontracting: false,
    asOf,
    ...over,
  };
}

describe("scoreVendor", () => {
  it("rates a fully controlled vendor low with no factors", () => {
    expect(scoreVendor(vendor())).toEqual({
      score: 0,
      rating: "LOW",
      factors: [],
    });
  });

  it("scores unknown controls at half weight", () => {
    const result = scoreVendor(
      vendor({ rightToAudit: null, dataLocalised: null }),
    );
    expect(result.score).toBe(15);
    expect(result.rating).toBe("LOW");
  });

  it("rates missing controls, poor SLA and expired contract high", () => {
    const result = scoreVendor(
      vendor({
        rightToAudit: false,
        dataLocalised: false,
        slaCompliance: 90,
        contractEnd: new Date("2026-11-30T00:00:00Z"),
        applicationCriticality: "CRITICAL",
      }),
    );
    // 15 + 15 + 15 + 10 + 10
    expect(result.score).toBe(65);
    expect(result.rating).toBe("HIGH");
    expect(result.factors.map((f) => f.label)).toContain("Contract expired");
  });

  it("flags a contract ending within 90 days", () => {
    const result = scoreVendor(
      vendor({ contractEnd: new Date("2027-01-31T00:00:00Z") }),
    );
    expect(result.factors).toEqual([
      { label: "Contract ends within 90 days", points: 5 },
    ]);
  });

  it("rates medium between 25 and 49", () => {
    const result = scoreVendor(
      vendor({ exitPlan: false, bcpTested: false, subcontracting: true }),
    );
    expect(result.score).toBe(30);
    expect(result.rating).toBe("MEDIUM");
  });
});

describe("evaluateDrill", () => {
  const targets = { rtoTargetMinutes: 120, rpoTargetMinutes: 15 };

  it("returns no outcome until both figures are recorded", () => {
    expect(
      evaluateDrill({
        ...targets,
        rtoAchievedMinutes: 100,
        rpoAchievedMinutes: null,
      }),
    ).toEqual({ outcome: null, rtoMet: true, rpoMet: null });
  });

  it("is MET when both are within target (inclusive)", () => {
    expect(
      evaluateDrill({
        ...targets,
        rtoAchievedMinutes: 120,
        rpoAchievedMinutes: 15,
      }).outcome,
    ).toBe("MET");
  });

  it("is PARTIALLY_MET when one misses", () => {
    expect(
      evaluateDrill({
        ...targets,
        rtoAchievedMinutes: 180,
        rpoAchievedMinutes: 10,
      }).outcome,
    ).toBe("PARTIALLY_MET");
  });

  it("is NOT_MET when both miss", () => {
    expect(
      evaluateDrill({
        ...targets,
        rtoAchievedMinutes: 180,
        rpoAchievedMinutes: 30,
      }).outcome,
    ).toBe("NOT_MET");
  });
});

describe("isDrillOverdue", () => {
  it("is overdue only while planned and past date", () => {
    const past = new Date("2026-11-01T00:00:00Z");
    expect(isDrillOverdue({ status: "PLANNED", plannedDate: past }, asOf)).toBe(
      true,
    );
    expect(
      isDrillOverdue({ status: "CONDUCTED", plannedDate: past }, asOf),
    ).toBe(false);
    expect(
      isDrillOverdue(
        { status: "PLANNED", plannedDate: new Date("2027-01-01T00:00:00Z") },
        asOf,
      ),
    ).toBe(false);
  });
});
