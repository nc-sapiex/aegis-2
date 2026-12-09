import { describe, expect, it } from "vitest";
import {
  buildSmartSuggestions,
  suggestSeverityFromEvidence,
  type PastObservation,
} from "@/lib/smart-suggestion-engine";

function obs(
  id: string,
  title: string,
  severity: PastObservation["severity"],
  extra: Partial<PastObservation> = {},
): PastObservation {
  return {
    id,
    title,
    description: title,
    recommendation: `Recommendation for ${id}`,
    severity,
    status: "CLOSED",
    branchId: `br-${id}`,
    branchName: `Branch ${id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    circulars: [],
    ...extra,
  };
}

describe("suggestSeverityFromEvidence", () => {
  it("returns null with no evidence", () => {
    expect(suggestSeverityFromEvidence(null, [])).toBeNull();
  });

  it("follows similarity-weighted votes", () => {
    const s = suggestSeverityFromEvidence(null, [
      { severity: "HIGH", similarity: 0.8 },
      { severity: "HIGH", similarity: 0.5 },
      { severity: "LOW", similarity: 0.9 },
    ])!;
    expect(s.severity).toBe("HIGH");
    expect(s.confidence).toBeCloseTo(1.3 / 2.2, 10);
    expect(s.reasons[0]).toContain("2 of 3");
  });

  it("lets a register-tick prior outweigh weak matches", () => {
    const s = suggestSeverityFromEvidence("CRITICAL", [
      { severity: "MEDIUM", similarity: 0.4 },
      { severity: "MEDIUM", similarity: 0.3 },
    ])!;
    expect(s.severity).toBe("CRITICAL");
    expect(s.reasons[0]).toContain("register tick");
  });

  it("breaks ties towards the more severe level", () => {
    const s = suggestSeverityFromEvidence(null, [
      { severity: "MEDIUM", similarity: 0.5 },
      { severity: "HIGH", similarity: 0.5 },
    ])!;
    expect(s.severity).toBe("HIGH");
  });
});

describe("buildSmartSuggestions", () => {
  const corpus: PastObservation[] = [
    obs("1", "Cash retention limit exceeded at the branch", "HIGH", {
      circulars: [
        {
          id: "c1",
          circularNumber: "RBI/2023-24/12",
          title: "Cash management",
          url: null,
        },
      ],
      recommendation: "Remit excess cash to the currency chest the same day.",
    }),
    obs("2", "Cash retention limit breached on three days", "HIGH", {
      circulars: [
        {
          id: "c1",
          circularNumber: "RBI/2023-24/12",
          title: "Cash management",
          url: null,
        },
      ],
      recommendation: "Remit excess cash to the currency chest the same day.",
    }),
    obs("3", "KYC periodic update pending", "MEDIUM"),
    obs("4", "Locker rent not recovered", "LOW"),
  ];

  it("returns similar observations best first with circulars and wording", () => {
    const s = buildSmartSuggestions({
      title: "Cash retention limit exceeded",
      description: "Cash held above the retention limit",
      corpus,
    });
    expect(s.similar.map((x) => x.id).sort()).toEqual(["1", "2"]);
    expect(s.severity!.severity).toBe("HIGH");
    expect(s.circulars).toHaveLength(1);
    expect(s.circulars[0].citedBy).toBe(2);
    // Identical recommendations are deduplicated.
    expect(s.recommendedWording).toHaveLength(1);
  });

  it("uses the RBIA tick through suggestSeverity as a prior", () => {
    const s = buildSmartSuggestions({
      title: "Something unrelated entirely",
      description: "No overlap with the corpus vocabulary whatsoever",
      corpus,
      tick: { scoreLabel: "NON_COMPLIANT", isCritical: true },
    });
    expect(s.similar).toEqual([]);
    expect(s.severity!.severity).toBe("CRITICAL");
  });

  it("caps similar findings at k (default 5)", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      obs(`m${i}`, `Cash retention limit exceeded case ${i}`, "HIGH"),
    );
    const s = buildSmartSuggestions({
      title: "Cash retention limit exceeded",
      description: "",
      corpus: many,
    });
    expect(s.similar).toHaveLength(5);
  });

  it("surfaces emerging themes from the latest cycle", () => {
    const recent = ["a", "b", "c"].map((id) =>
      obs(id, "Gold loan valuation not done by approved valuer", "HIGH", {
        recent: true,
      }),
    );
    const s = buildSmartSuggestions({
      title: "x",
      description: "",
      corpus: [...corpus, ...recent],
    });
    expect(s.emergingThemes.length).toBeGreaterThan(0);
    expect(s.emergingThemes.every((t) => t.emerging)).toBe(true);
  });
});
