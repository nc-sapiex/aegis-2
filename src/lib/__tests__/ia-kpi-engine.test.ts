import { describe, it, expect } from "vitest";
import {
  auditorUtilisation,
  auditsOnTime,
  avgDaysToReport,
  complianceClosureSla,
  computeIaKpis,
  fiscalQuarterEnd,
  fiscalYearPeriod,
  highSeverityResolution,
  kpiState,
  planCompletion,
  plannedEndFor,
  repeatFindingRate,
  type KpiEngagementInput,
} from "../ia-kpi-engine";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const FY = { from: d("2025-04-01"), to: d("2026-03-31") };

function eng(overrides: Partial<KpiEngagementInput> = {}): KpiEngagementInput {
  return {
    status: "COMPLETED",
    plannedEnd: d("2025-06-30"),
    actualStart: d("2025-06-01"),
    actualEnd: d("2025-06-25"),
    reportIssuedAt: d("2025-06-21"),
    ...overrides,
  };
}

describe("kpiState", () => {
  it("is NO_DATA for a null value", () => {
    expect(kpiState(null, { min: 1 })).toBe("NO_DATA");
  });
  it("compares against min and max", () => {
    expect(kpiState(70, { min: 75, max: 85 })).toBe("BELOW_TARGET");
    expect(kpiState(90, { min: 75, max: 85 })).toBe("ABOVE_TARGET");
    expect(kpiState(75, { min: 75, max: 85 })).toBe("WITHIN_TARGET");
    expect(kpiState(15, { max: 15 })).toBe("WITHIN_TARGET");
  });
});

describe("planCompletion", () => {
  it("counts only engagements due by asOf and ignores cancelled ones", () => {
    const r = planCompletion(
      [
        eng(),
        eng({ status: "IN_PROGRESS", plannedEnd: d("2025-07-31") }),
        eng({ status: "IN_PROGRESS", plannedEnd: d("2025-12-31") }), // not due
        eng({ status: "CANCELLED", plannedEnd: d("2025-05-31") }),
      ],
      FY,
      d("2025-09-01"),
    );
    expect(r.denominator).toBe(2);
    expect(r.numerator).toBe(1);
    expect(r.value).toBe(50);
    expect(r.state).toBe("BELOW_TARGET");
  });

  it("counts an undated engagement only once the period has ended", () => {
    const undated = eng({ status: "PLANNED", plannedEnd: null });
    expect(planCompletion([undated], FY, d("2025-09-01")).denominator).toBe(0);
    expect(planCompletion([undated], FY, d("2026-04-10")).denominator).toBe(1);
  });

  it("returns null, not zero, with nothing due", () => {
    const r = planCompletion([], FY, d("2025-09-01"));
    expect(r.value).toBeNull();
    expect(r.state).toBe("NO_DATA");
  });
});

describe("auditsOnTime", () => {
  it("compares actual end with planned completion by calendar day", () => {
    const r = auditsOnTime([
      eng({ actualEnd: new Date("2025-06-30T18:00:00Z") }), // same day
      eng({ actualEnd: d("2025-07-02") }), // late
      eng({ status: "IN_PROGRESS", actualEnd: null }), // not measured
      eng({ plannedEnd: null }), // not measured
    ]);
    expect(r.numerator).toBe(1);
    expect(r.denominator).toBe(2);
    expect(r.value).toBe(50);
  });
});

describe("avgDaysToReport", () => {
  it("averages start-to-issue days over engagements with both dates", () => {
    const r = avgDaysToReport([
      eng({ actualStart: d("2025-06-01"), reportIssuedAt: d("2025-06-21") }), // 20
      eng({ actualStart: d("2025-07-01"), reportIssuedAt: d("2025-07-26") }), // 25
      eng({ reportIssuedAt: null }),
    ]);
    expect(r.denominator).toBe(2);
    expect(r.value).toBe(22.5);
    expect(r.unit).toBe("days");
    expect(r.state).toBe("WITHIN_TARGET");
  });

  it("flags a cycle that is too fast as above-or-below target", () => {
    const r = avgDaysToReport([
      eng({ actualStart: d("2025-06-01"), reportIssuedAt: d("2025-06-05") }),
    ]);
    expect(r.value).toBe(4);
    expect(r.state).toBe("BELOW_TARGET");
  });
});

describe("compliance closure", () => {
  const items = [
    { dueDate: d("2025-05-31"), closedAt: d("2025-05-20"), severity: "LOW" },
    { dueDate: d("2025-05-31"), closedAt: d("2025-06-15"), severity: "HIGH" }, // late
    { dueDate: d("2025-06-30"), closedAt: null, severity: "CRITICAL" }, // overdue
    { dueDate: d("2025-12-31"), closedAt: d("2025-07-01"), severity: "HIGH" }, // early
    { dueDate: d("2025-12-31"), closedAt: null, severity: "MEDIUM" }, // not due
    { dueDate: d("2024-12-31"), closedAt: d("2024-12-01"), severity: "LOW" }, // other year
  ];

  it("measures items due so far or already closed, within the period", () => {
    const r = complianceClosureSla(items, FY, d("2025-08-01"));
    expect(r.denominator).toBe(4);
    expect(r.numerator).toBe(2);
    expect(r.value).toBe(50);
  });

  it("restricts high-severity resolution to HIGH and CRITICAL", () => {
    const r = highSeverityResolution(items, FY, d("2025-08-01"));
    expect(r.denominator).toBe(3);
    expect(r.numerator).toBe(1);
    expect(r.value).toBe(33.3);
  });
});

describe("repeatFindingRate", () => {
  it("excludes drafts and is bad when high", () => {
    const r = repeatFindingRate([
      { status: "ISSUED", isRepeat: true },
      { status: "CLOSED", isRepeat: false },
      { status: "SUBMITTED", isRepeat: false },
      { status: "REVIEWED", isRepeat: false },
      { status: "DRAFT", isRepeat: true },
    ]);
    expect(r.denominator).toBe(4);
    expect(r.value).toBe(25);
    expect(r.badWhen).toBe("high");
    expect(r.state).toBe("ABOVE_TARGET");
  });
});

describe("auditorUtilisation", () => {
  // Mon 2 Jun 2025 .. Fri 13 Jun 2025: ten working days.
  const period = { from: d("2025-06-02"), to: d("2025-06-13") };

  it("counts overlapping assignments for one auditor once", () => {
    const r = auditorUtilisation(
      1,
      [
        { userId: "a", start: d("2025-06-02"), end: d("2025-06-06") }, // 5
        { userId: "a", start: d("2025-06-05"), end: d("2025-06-10") }, // +2 new (9,10)
      ],
      period,
      d("2025-06-13"),
    );
    expect(r.denominator).toBe(10);
    expect(r.numerator).toBe(7);
    expect(r.value).toBe(70);
  });

  it("clips to the period, runs open assignments to asOf, skips weekends", () => {
    const r = auditorUtilisation(
      2,
      [
        { userId: "a", start: d("2025-05-20"), end: d("2025-06-03") }, // 2 in window
        { userId: "b", start: d("2025-06-07"), end: null }, // Sat start, to asOf Wed 11th: 9,10,11
        { userId: "c", start: null, end: null }, // never started
      ],
      period,
      d("2025-06-11"),
    );
    // window 2..11 Jun = 8 working days × 2 auditors
    expect(r.denominator).toBe(16);
    expect(r.numerator).toBe(5);
    expect(r.value).toBe(31.3);
  });

  it("is NO_DATA with no auditors", () => {
    expect(auditorUtilisation(0, [], period, d("2025-06-13")).value).toBeNull();
  });
});

describe("computeIaKpis", () => {
  it("returns all seven KPIs in display order", () => {
    const kpis = computeIaKpis({
      period: FY,
      asOf: d("2025-09-01"),
      engagements: [],
      complianceItems: [],
      observations: [],
      auditorCount: 0,
      assignments: [],
    });
    expect(kpis.map((k) => k.key)).toEqual([
      "plan_completion",
      "audits_on_time",
      "avg_days_to_report",
      "compliance_closure_sla",
      "high_severity_resolution",
      "repeat_finding_rate",
      "auditor_utilisation",
    ]);
    expect(kpis.every((k) => k.state === "NO_DATA")).toBe(true);
  });
});

describe("planned end and periods", () => {
  it("gives each fiscal quarter's last day in UTC", () => {
    expect(fiscalQuarterEnd(2025, "Q1_APR_JUN")).toEqual(d("2025-06-30"));
    expect(fiscalQuarterEnd(2025, "Q2_JUL_SEP")).toEqual(d("2025-09-30"));
    expect(fiscalQuarterEnd(2025, "Q3_OCT_DEC")).toEqual(d("2025-12-31"));
    expect(fiscalQuarterEnd(2025, "Q4_JAN_MAR")).toEqual(d("2026-03-31"));
  });

  it("builds the fiscal year from 1 Apr to 31 Mar in UTC", () => {
    expect(fiscalYearPeriod(2025)).toEqual(FY);
  });

  it("prefers completionDate, then the plan end date, then the quarter end", () => {
    const plan = { year: 2025, quarter: "Q2_JUL_SEP" as const, endDate: null };
    expect(plannedEndFor({ completionDate: d("2025-08-15"), plan })).toEqual(
      d("2025-08-15"),
    );
    expect(
      plannedEndFor({
        completionDate: null,
        plan: { ...plan, endDate: d("2025-09-20") },
      }),
    ).toEqual(d("2025-09-20"));
    expect(plannedEndFor({ completionDate: null, plan })).toEqual(
      d("2025-09-30"),
    );
  });
});
