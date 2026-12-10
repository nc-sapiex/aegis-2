import { describe, it, expect } from "vitest";
import {
  buildGapList,
  canCompleteCycle,
  canTransitionAction,
  isActionOverdue,
  isGap,
  isQaRating,
  overallRating,
  summariseCycle,
  validateRating,
} from "../qa-assessment-engine";
import {
  QA_FRAMEWORK,
  criterionOrder,
  flattenFramework,
} from "../qa-framework";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("QA framework seed", () => {
  const flat = flattenFramework();

  it("has unique criterion and group codes", () => {
    expect(new Set(flat.map((c) => c.code)).size).toBe(flat.length);
    const groups = QA_FRAMEWORK.groups.map((g) => g.code);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("prefixes each criterion with its group code and has text and a reference", () => {
    for (const c of flat) {
      expect(c.code.startsWith(`${c.groupCode}.`)).toBe(true);
      expect(c.text.length).toBeGreaterThan(20);
      expect(c.reference.length).toBeGreaterThan(0);
    }
  });

  it("covers both IIA-aligned and RBI RBIA standards", () => {
    const sources = new Set(QA_FRAMEWORK.groups.map((g) => g.source));
    expect(sources).toEqual(new Set(["IIA", "RBI"]));
  });

  it("orders criteria by framework position", () => {
    const order = criterionOrder();
    expect(order.get(flat[0].code)).toBe(0);
    expect(order.get(flat[flat.length - 1].code)).toBe(flat.length - 1);
  });
});

describe("ratings", () => {
  it("recognises the four ratings only", () => {
    expect(isQaRating("CONFORMS")).toBe(true);
    expect(isQaRating("GENERALLY_CONFORMS")).toBe(false);
    expect(isQaRating(null)).toBe(false);
  });

  it("treats partial and does-not-conform as gaps", () => {
    expect(isGap("PARTIALLY_CONFORMS")).toBe(true);
    expect(isGap("DOES_NOT_CONFORM")).toBe(true);
    expect(isGap("CONFORMS")).toBe(false);
    expect(isGap("NOT_APPLICABLE")).toBe(false);
    expect(isGap(null)).toBe(false);
  });

  it("requires evidence for applicable ratings and remarks short of conforming", () => {
    expect(
      validateRating({ rating: "CONFORMS", evidence: "Charter v3" }),
    ).toEqual({
      ok: true,
    });
    expect(validateRating({ rating: "CONFORMS", evidence: "  " }).ok).toBe(
      false,
    );
    expect(
      validateRating({ rating: "PARTIALLY_CONFORMS", evidence: "x" }).ok,
    ).toBe(false);
    expect(
      validateRating({
        rating: "DOES_NOT_CONFORM",
        evidence: "x",
        remarks: "No EQA since 2019",
      }).ok,
    ).toBe(true);
    expect(validateRating({ rating: "NOT_APPLICABLE" })).toEqual({
      ok: false,
      error: "Give the reason this criterion does not apply.",
    });
    expect(
      validateRating({ rating: "NOT_APPLICABLE", remarks: "No IS function" })
        .ok,
    ).toBe(true);
  });
});

describe("overallRating", () => {
  it("is generally conforms with no DNC and at most 10% partial", () => {
    expect(overallRating({ conforms: 9, partial: 1, doesNotConform: 0 })).toBe(
      "CONFORMS",
    );
  });
  it("is partially conforms with any DNC under 20%, or partials over 10%", () => {
    expect(overallRating({ conforms: 9, partial: 0, doesNotConform: 1 })).toBe(
      "PARTIALLY_CONFORMS",
    );
    expect(overallRating({ conforms: 8, partial: 2, doesNotConform: 0 })).toBe(
      "PARTIALLY_CONFORMS",
    );
  });
  it("does not conform at 20% DNC or more", () => {
    expect(overallRating({ conforms: 8, partial: 0, doesNotConform: 2 })).toBe(
      "DOES_NOT_CONFORM",
    );
  });
  it("is null when nothing is applicable", () => {
    expect(overallRating({ conforms: 0, partial: 0, doesNotConform: 0 })).toBe(
      null,
    );
  });
});

describe("summariseCycle", () => {
  it("counts per group and withholds the opinion while criteria are unrated", () => {
    const s = summariseCycle([
      { groupCode: "A", rating: "CONFORMS" },
      { groupCode: "A", rating: "PARTIALLY_CONFORMS" },
      { groupCode: "B", rating: "NOT_APPLICABLE" },
      { groupCode: "B", rating: null },
    ]);
    expect(s.total).toBe(4);
    expect(s.rated).toBe(3);
    expect(s.unrated).toBe(1);
    expect(s.gaps).toBe(1);
    expect(s.overall).toBeNull();
    expect(s.groups).toEqual([
      expect.objectContaining({
        groupCode: "A",
        conformancePct: 50,
        partial: 1,
      }),
      expect.objectContaining({
        groupCode: "B",
        conformancePct: null,
        notApplicable: 1,
      }),
    ]);
    expect(canCompleteCycle(s)).toEqual({
      ok: false,
      error: "1 criteria are not yet rated.",
    });
  });

  it("gives the opinion once all are rated", () => {
    const s = summariseCycle([
      { groupCode: "A", rating: "CONFORMS" },
      { groupCode: "A", rating: "DOES_NOT_CONFORM" },
    ]);
    expect(s.overall).toBe("DOES_NOT_CONFORM");
    expect(canCompleteCycle(s)).toEqual({ ok: true });
  });

  it("refuses to complete an empty cycle", () => {
    expect(canCompleteCycle(summariseCycle([])).ok).toBe(false);
  });
});

describe("improvement actions", () => {
  it("allows only listed transitions", () => {
    expect(canTransitionAction("OPEN", "IN_PROGRESS")).toBe(true);
    expect(canTransitionAction("COMPLETED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionAction("COMPLETED", "CANCELLED")).toBe(false);
    expect(canTransitionAction("CANCELLED", "COMPLETED")).toBe(false);
  });

  it("is overdue only while open and past the target day", () => {
    const asOf = new Date("2026-01-10T15:00:00Z");
    expect(
      isActionOverdue({ status: "OPEN", targetDate: d("2026-01-10") }, asOf),
    ).toBe(false);
    expect(
      isActionOverdue(
        { status: "IN_PROGRESS", targetDate: d("2026-01-09") },
        asOf,
      ),
    ).toBe(true);
    expect(
      isActionOverdue(
        { status: "COMPLETED", targetDate: d("2026-01-01") },
        asOf,
      ),
    ).toBe(false);
  });

  it("lists gaps, does-not-conform first, with action counts", () => {
    const asOf = d("2026-02-01");
    const gaps = buildGapList(
      [
        {
          assessmentId: "1",
          criterionCode: "A.1",
          groupCode: "A",
          rating: "PARTIALLY_CONFORMS",
          actions: [],
        },
        {
          assessmentId: "2",
          criterionCode: "A.2",
          groupCode: "A",
          rating: "CONFORMS",
          actions: [],
        },
        {
          assessmentId: "3",
          criterionCode: "B.1",
          groupCode: "B",
          rating: "DOES_NOT_CONFORM",
          actions: [
            { status: "OPEN", targetDate: d("2026-01-15") },
            { status: "COMPLETED", targetDate: d("2026-01-01") },
            { status: "CANCELLED", targetDate: d("2026-01-01") },
          ],
        },
        {
          assessmentId: "4",
          criterionCode: "B.2",
          groupCode: "B",
          rating: "PARTIALLY_CONFORMS",
          actions: [{ status: "COMPLETED", targetDate: d("2026-01-01") }],
        },
      ],
      asOf,
    );
    expect(gaps.map((g) => g.criterionCode)).toEqual(["B.1", "A.1", "B.2"]);
    expect(gaps[0]).toMatchObject({
      openActions: 1,
      overdueActions: 1,
      completedActions: 1,
      unaddressed: false,
      remediated: false,
    });
    expect(gaps[1]).toMatchObject({ unaddressed: true, remediated: false });
    expect(gaps[2]).toMatchObject({ unaddressed: false, remediated: true });
  });
});
