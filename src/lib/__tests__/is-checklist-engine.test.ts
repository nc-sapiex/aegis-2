import { describe, it, expect } from "vitest";
import {
  applyResponse,
  buildGapAnalysis,
  CHECKLIST_CATEGORIES,
  computeRating,
  instantiateItems,
  linkObservation,
  parseItems,
  suggestedSeverity,
  summarize,
  type ChecklistItem,
  type ChecklistTemplate,
} from "../is-checklist-engine";
import {
  getChecklistTemplate,
  IS_CHECKLIST_TEMPLATES,
} from "../is-checklist-templates";

const template: ChecklistTemplate = {
  code: "IS-TST",
  version: "1.0",
  category: "CBS",
  name: "Test",
  description: "Test template",
  reference: "Test",
  items: [
    {
      code: "TST-01",
      area: "A",
      question: "Critical control",
      riskLevel: "CRITICAL",
    },
    { code: "TST-02", area: "A", question: "High control", riskLevel: "HIGH" },
    {
      code: "TST-03",
      area: "B",
      question: "Medium control",
      riskLevel: "MEDIUM",
    },
    { code: "TST-04", area: "B", question: "Low control", riskLevel: "LOW" },
  ],
};

function answered(
  responses: Array<ChecklistItem["response"]>,
): ChecklistItem[] {
  return instantiateItems(template).map((item, i) => ({
    ...item,
    response: responses[i],
    evidence: responses[i] === "COMPLIANT" ? "seen" : null,
    remarks: responses[i] && responses[i] !== "COMPLIANT" ? "note" : null,
  }));
}

describe("seeded templates", () => {
  it("ships one valid template per category", () => {
    expect(IS_CHECKLIST_TEMPLATES.map((t) => t.category).sort()).toEqual(
      [...CHECKLIST_CATEGORIES].sort(),
    );
  });

  it("has unique template and item codes", () => {
    const templateCodes = IS_CHECKLIST_TEMPLATES.map((t) => t.code);
    expect(new Set(templateCodes).size).toBe(templateCodes.length);
    const itemCodes = IS_CHECKLIST_TEMPLATES.flatMap((t) =>
      t.items.map((i) => i.code),
    );
    expect(new Set(itemCodes).size).toBe(itemCodes.length);
  });

  it("covers the RBI cyber framework template", () => {
    const cyber = getChecklistTemplate("IS-CYB");
    expect(cyber?.reference).toMatch(/Cyber Security Framework/);
    expect(cyber?.items.length).toBeGreaterThanOrEqual(8);
  });
});

describe("instantiateItems / parseItems", () => {
  it("starts every item unanswered", () => {
    const items = instantiateItems(template);
    expect(items).toHaveLength(4);
    expect(items.every((i) => i.response === null)).toBe(true);
  });

  it("round-trips its own output", () => {
    const items = answered(["COMPLIANT", "PARTIAL", null, "NOT_APPLICABLE"]);
    expect(parseItems(JSON.parse(JSON.stringify(items)))).toEqual(items);
  });

  it("tolerates legacy rows keyed by id with no risk level", () => {
    const parsed = parseItems([
      { id: "old-1", question: "Legacy check", response: "NON_COMPLIANT" },
      null,
      { response: "BOGUS" },
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      code: "old-1",
      riskLevel: "MEDIUM",
      response: "NON_COMPLIANT",
    });
    expect(parsed[1]).toMatchObject({ code: "ITEM-2", response: null });
    expect(parseItems("not an array")).toEqual([]);
  });
});

describe("applyResponse", () => {
  const items = instantiateItems(template);

  it("requires evidence for compliant", () => {
    expect(
      applyResponse(items, "TST-01", { response: "COMPLIANT", evidence: " " }),
    ).toEqual({
      ok: false,
      error: "Record the evidence seen for a compliant item.",
    });
  });

  it("requires remarks for an exception and for N/A", () => {
    expect(
      applyResponse(items, "TST-01", { response: "NON_COMPLIANT" }).ok,
    ).toBe(false);
    expect(applyResponse(items, "TST-01", { response: "PARTIAL" }).ok).toBe(
      false,
    );
    expect(
      applyResponse(items, "TST-01", { response: "NOT_APPLICABLE" }).ok,
    ).toBe(false);
  });

  it("records an answer without mutating the input", () => {
    const result = applyResponse(items, "TST-02", {
      response: "NON_COMPLIANT",
      remarks: "No review evidenced",
      evidence: "Access review file",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[1]).toMatchObject({
      response: "NON_COMPLIANT",
      remarks: "No review evidenced",
      evidence: "Access review file",
    });
    expect(items[1].response).toBeNull();
  });

  it("rejects an unknown item", () => {
    expect(
      applyResponse(items, "NOPE", { response: "COMPLIANT", evidence: "x" }),
    ).toEqual({ ok: false, error: "Checklist item not found." });
  });

  it("keeps a raised item an exception", () => {
    const raised = answered(["NON_COMPLIANT", null, null, null]);
    raised[0].observationId = "obs-1";
    expect(
      applyResponse(raised, "TST-01", { response: "COMPLIANT", evidence: "x" })
        .ok,
    ).toBe(false);
    expect(
      applyResponse(raised, "TST-01", { response: "PARTIAL", remarks: "y" }).ok,
    ).toBe(true);
  });
});

describe("linkObservation", () => {
  it("links only exceptions, once", () => {
    const items = answered(["NON_COMPLIANT", "COMPLIANT", null, null]);
    expect(linkObservation(items, "TST-02", "obs").ok).toBe(false);
    const linked = linkObservation(items, "TST-01", "obs-1");
    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    expect(linked.items[0].observationId).toBe("obs-1");
    expect(linkObservation(linked.items, "TST-01", "obs-2")).toEqual({
      ok: false,
      error: "An observation is already raised.",
    });
  });
});

describe("summarize", () => {
  it("counts responses and weights partial at half", () => {
    const s = summarize(
      answered(["COMPLIANT", "PARTIAL", "NON_COMPLIANT", "NOT_APPLICABLE"]),
    );
    expect(s).toMatchObject({
      total: 4,
      answered: 4,
      unanswered: 0,
      compliant: 1,
      partial: 1,
      nonCompliant: 1,
      notApplicable: 1,
      exceptions: 2,
      criticalExceptions: 0,
    });
    expect(s.complianceRate).toBeCloseTo(0.5);
  });

  it("has no rate when nothing applicable is answered", () => {
    expect(summarize(instantiateItems(template)).complianceRate).toBeNull();
  });
});

describe("computeRating", () => {
  it("is null while items are open", () => {
    expect(computeRating(answered(["COMPLIANT", null, null, null]))).toBeNull();
  });

  it("is unsatisfactory when a critical control fails", () => {
    expect(
      computeRating(
        answered(["NON_COMPLIANT", "COMPLIANT", "COMPLIANT", "COMPLIANT"]),
      ),
    ).toBe("UNSATISFACTORY");
  });

  it("needs improvement when a high control fails", () => {
    expect(
      computeRating(
        answered(["COMPLIANT", "NON_COMPLIANT", "COMPLIANT", "COMPLIANT"]),
      ),
    ).toBe("NEEDS_IMPROVEMENT");
  });

  it("needs improvement when a critical control is only partly met", () => {
    expect(
      computeRating(
        answered(["PARTIAL", "COMPLIANT", "COMPLIANT", "COMPLIANT"]),
      ),
    ).toBe("NEEDS_IMPROVEMENT");
  });

  it("is satisfactory when only a low control is partial", () => {
    // rate = 3.5 / 4 = 0.875
    expect(
      computeRating(
        answered(["COMPLIANT", "COMPLIANT", "COMPLIANT", "PARTIAL"]),
      ),
    ).toBe("SATISFACTORY");
  });

  it("is satisfactory when everything is N/A", () => {
    expect(
      computeRating(
        answered([
          "NOT_APPLICABLE",
          "NOT_APPLICABLE",
          "NOT_APPLICABLE",
          "NOT_APPLICABLE",
        ]),
      ),
    ).toBe("SATISFACTORY");
  });
});

describe("suggestedSeverity", () => {
  it("uses the risk level, one lower when partial, floored at LOW", () => {
    const [crit, , , low] = answered(["NON_COMPLIANT", null, null, "PARTIAL"]);
    expect(suggestedSeverity(crit)).toBe("CRITICAL");
    expect(suggestedSeverity({ ...crit, response: "PARTIAL" })).toBe("HIGH");
    expect(suggestedSeverity(low)).toBe("LOW");
  });
});

describe("buildGapAnalysis", () => {
  it("groups exceptions by domain and application, worst first", () => {
    const cbsItems = answered([
      "NON_COMPLIANT",
      "PARTIAL",
      "COMPLIANT",
      "NOT_APPLICABLE",
    ]);
    cbsItems[0].observationId = "obs-1";
    const gap = buildGapAnalysis([
      {
        category: "CBS",
        applicationId: "app-1",
        applicationName: "Finacle",
        items: cbsItems,
      },
      {
        category: "CYBER_SECURITY",
        applicationId: null,
        applicationName: null,
        items: answered(["COMPLIANT", "COMPLIANT", "PARTIAL", "COMPLIANT"]),
      },
      {
        category: "CBS",
        applicationId: "app-1",
        applicationName: "Finacle",
        items: answered(["COMPLIANT", "COMPLIANT", "COMPLIANT", "COMPLIANT"]),
      },
    ]);

    expect(gap.byDomain.map((r) => r.key)).toEqual(["CBS", "CYBER_SECURITY"]);
    expect(gap.byDomain[0]).toMatchObject({
      label: "Core banking system",
      checklists: 2,
      applicable: 7,
      exceptions: 2,
      nonCompliant: 1,
      partial: 1,
      critical: 1,
      high: 1,
      raised: 1,
    });
    // (5 compliant + 0.5) / 7
    expect(gap.byDomain[0].complianceRate).toBeCloseTo(5.5 / 7);

    expect(gap.byApplication.map((r) => r.label)).toEqual([
      "Finacle",
      "No application (bank-wide)",
    ]);
    expect(gap.totals).toMatchObject({ checklists: 3, exceptions: 3 });
  });

  it("returns empty groups for no checklists", () => {
    const gap = buildGapAnalysis([]);
    expect(gap.byDomain).toEqual([]);
    expect(gap.totals.complianceRate).toBeNull();
  });
});
