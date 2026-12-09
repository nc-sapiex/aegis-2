import { describe, expect, it } from "vitest";
import {
  addMonthsUtc,
  defaultAuditTypes,
  defaultSurpriseRequired,
  dueCalendar,
  evaluateCoverage,
  overdueAgainstRbi,
  requiredFrequencyMonths,
} from "../audit-universe-engine";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("RBI periodicity", () => {
  it("RBIA is risk-based 12 / 18 / 24 months", () => {
    expect(requiredFrequencyMonths("RBIA", 4.2)).toBe(12);
    expect(requiredFrequencyMonths("RBIA", 3)).toBe(18);
    expect(requiredFrequencyMonths("RBIA", 1.2)).toBe(24);
    expect(requiredFrequencyMonths("RBIA", null)).toBe(24);
  });

  it("other audit types are fixed", () => {
    expect(requiredFrequencyMonths("INTERNAL_INSPECTION", 1)).toBe(12);
    expect(requiredFrequencyMonths("CONCURRENT", 5)).toBe(1);
    expect(requiredFrequencyMonths("IS_AUDIT", null)).toBe(12);
    expect(requiredFrequencyMonths("STATUTORY", null)).toBe(12);
  });

  it("internal inspection defaults to surprise character", () => {
    expect(defaultSurpriseRequired("INTERNAL_INSPECTION")).toBe(true);
    expect(defaultSurpriseRequired("RBIA")).toBe(false);
  });

  it("starts each entity type with sensible audit types", () => {
    expect(defaultAuditTypes("BRANCH")).toEqual([
      "RBIA",
      "INTERNAL_INSPECTION",
    ]);
    expect(defaultAuditTypes("VENDOR")).toEqual(["IS_AUDIT"]);
    expect(defaultAuditTypes("HO_DEPARTMENT")).toEqual(["RBIA"]);
  });
});

describe("addMonthsUtc", () => {
  it("clamps to the end of a shorter month", () => {
    expect(addMonthsUtc(d("2026-01-31"), 1)).toEqual(d("2026-02-28"));
    expect(addMonthsUtc(d("2024-01-31"), 1)).toEqual(d("2024-02-29"));
  });

  it("crosses year boundaries", () => {
    expect(addMonthsUtc(d("2025-11-15"), 18)).toEqual(d("2027-05-15"));
  });
});

describe("evaluateCoverage", () => {
  const asOf = d("2026-12-09");

  it("never audited", () => {
    const c = evaluateCoverage(
      { auditType: "RBIA", lastAuditDate: null, frequencyOverride: null },
      4,
      asOf,
    );
    expect(c.status).toBe("NEVER_AUDITED");
    expect(c.rbiDueDate).toBe(null);
  });

  it("overdue against RBI with days past due", () => {
    const c = evaluateCoverage(
      {
        auditType: "INTERNAL_INSPECTION",
        lastAuditDate: d("2025-11-29"),
        frequencyOverride: null,
      },
      null,
      asOf,
    );
    expect(c.rbiDueDate).toEqual(d("2026-11-29"));
    expect(c.status).toBe("OVERDUE");
    expect(c.daysPastRbiDue).toBe(10);
  });

  it("due soon inside the 30-day window, on track outside it", () => {
    const soon = evaluateCoverage(
      {
        auditType: "IS_AUDIT",
        lastAuditDate: d("2025-12-30"),
        frequencyOverride: null,
      },
      null,
      asOf,
    );
    expect(soon.status).toBe("DUE_SOON");
    const fine = evaluateCoverage(
      {
        auditType: "IS_AUDIT",
        lastAuditDate: d("2026-06-01"),
        frequencyOverride: null,
      },
      null,
      asOf,
    );
    expect(fine.status).toBe("ON_TRACK");
  });

  it("concurrent uses a 7-day window", () => {
    const c = evaluateCoverage(
      {
        auditType: "CONCURRENT",
        lastAuditDate: d("2026-11-20"),
        frequencyOverride: null,
      },
      null,
      asOf,
    );
    expect(c.rbiDueDate).toEqual(d("2026-12-20"));
    expect(c.status).toBe("ON_TRACK");
  });

  it("flags a plan longer than RBI allows but measures due date against RBI", () => {
    const c = evaluateCoverage(
      {
        auditType: "RBIA",
        lastAuditDate: d("2026-01-01"),
        frequencyOverride: 24,
      },
      4,
      asOf,
    );
    expect(c.requiredMonths).toBe(12);
    expect(c.plannedMonths).toBe(24);
    expect(c.planExceedsRbi).toBe(true);
    expect(c.rbiDueDate).toEqual(d("2027-01-01"));
    expect(c.plannedDueDate).toEqual(d("2028-01-01"));
    expect(c.status).toBe("DUE_SOON");
  });
});

describe("overdue view and due calendar", () => {
  const asOf = d("2026-12-09");
  const rows = [
    { lastAuditDate: d("2026-06-01"), id: "fine" },
    { lastAuditDate: d("2025-10-01"), id: "late-69" },
    { lastAuditDate: null, id: "never" },
    { lastAuditDate: d("2025-12-01"), id: "late-8" },
  ].map((r) => ({
    item: r.id,
    coverage: evaluateCoverage(
      {
        auditType: "STATUTORY",
        lastAuditDate: r.lastAuditDate,
        frequencyOverride: null,
      },
      null,
      asOf,
    ),
  }));

  it("lists overdue worst-first, then never-audited", () => {
    expect(overdueAgainstRbi(rows).map((r) => r.item)).toEqual([
      "late-69",
      "late-8",
      "never",
    ]);
  });

  it("buckets due dates by month with overdue in the current month", () => {
    const cal = dueCalendar(rows, asOf, 12);
    expect(cal).toHaveLength(12);
    expect(cal[0].month).toBe("2026-12");
    expect(cal[0].items.map((r) => r.item)).toEqual(["late-69", "late-8"]);
    expect(cal[6].month).toBe("2027-06");
    expect(cal[6].items.map((r) => r.item)).toEqual(["fine"]);
  });
});
