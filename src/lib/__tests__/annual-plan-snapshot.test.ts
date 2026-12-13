import { describe, it, expect } from "vitest";
import {
  buildAnnualPlanSnapshot,
  buildSnapshotRows,
  countsTowardPlan,
  parseAnnualPlanSnapshot,
  type SnapshotEngagement,
} from "@/lib/annual-plan-snapshot";

function eng(over: Partial<SnapshotEngagement> = {}): SnapshotEngagement {
  return {
    id: "e1",
    status: "PLANNED",
    auditType: "RBIA",
    scheduledStartDate: new Date("2026-10-05T00:00:00Z"),
    completionDate: new Date("2026-10-30T00:00:00Z"),
    auditPlan: { quarter: "Q3_OCT_DEC" },
    branch: {
      code: "BR002",
      name: "Kothrud Branch",
      ramScore: "3.75",
      ramRating: "VERY_HIGH",
      auditFrequency: 12,
    },
    ...over,
  };
}

describe("countsTowardPlan", () => {
  it("excludes surprise audits and cancelled engagements", () => {
    expect(countsTowardPlan({ auditType: "RBIA", status: "PLANNED" })).toBe(
      true,
    );
    expect(countsTowardPlan({ auditType: "SURPRISE", status: "PLANNED" })).toBe(
      false,
    );
    expect(countsTowardPlan({ auditType: "RBIA", status: "CANCELLED" })).toBe(
      false,
    );
    expect(countsTowardPlan({ auditType: null, status: "IN_PROGRESS" })).toBe(
      true,
    );
  });
});

describe("buildSnapshotRows", () => {
  it("maps branch, quarter, planned dates, RAM score and frequency", () => {
    expect(buildSnapshotRows([eng()])).toEqual([
      {
        engagementId: "e1",
        branchCode: "BR002",
        branchName: "Kothrud Branch",
        quarter: "Q3_OCT_DEC",
        plannedStart: "2026-10-05",
        plannedEnd: "2026-10-30",
        ramScore: 3.75,
        ramRating: "VERY_HIGH",
        auditFrequency: 12,
      },
    ]);
  });

  it("orders by quarter, then start date, then branch code", () => {
    const rows = buildSnapshotRows([
      eng({ id: "q4", auditPlan: { quarter: "Q4_JAN_MAR" } }),
      eng({
        id: "q1-late",
        auditPlan: { quarter: "Q1_APR_JUN" },
        scheduledStartDate: new Date("2026-06-01T00:00:00Z"),
      }),
      eng({
        id: "q1-early",
        auditPlan: { quarter: "Q1_APR_JUN" },
        scheduledStartDate: new Date("2026-04-10T00:00:00Z"),
      }),
    ]);
    expect(rows.map((r) => r.engagementId)).toEqual([
      "q1-early",
      "q1-late",
      "q4",
    ]);
  });

  it("drops surprise and cancelled engagements and tolerates no branch", () => {
    const rows = buildSnapshotRows([
      eng({ id: "s", auditType: "SURPRISE" }),
      eng({ id: "c", status: "CANCELLED" }),
      eng({ id: "nb", branch: null, scheduledStartDate: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      engagementId: "nb",
      branchCode: null,
      ramScore: null,
      plannedStart: null,
    });
  });
});

describe("buildAnnualPlanSnapshot / parseAnnualPlanSnapshot", () => {
  it("round-trips through JSON", () => {
    const snapshot = buildAnnualPlanSnapshot({
      fiscalYear: 2026,
      version: 2,
      takenAt: new Date("2026-12-03T10:00:00Z"),
      engagements: [eng()],
    });
    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      fiscalYear: 2026,
      version: 2,
      takenAt: "2026-12-03T10:00:00.000Z",
    });
    expect(
      parseAnnualPlanSnapshot(JSON.parse(JSON.stringify(snapshot))),
    ).toEqual(snapshot);
  });

  it("rejects anything that is not a snapshot", () => {
    expect(parseAnnualPlanSnapshot(null)).toBeNull();
    expect(parseAnnualPlanSnapshot({ rows: [] })).toBeNull();
    expect(
      parseAnnualPlanSnapshot({
        schemaVersion: 1,
        fiscalYear: 2026,
        version: 1,
        takenAt: "x",
        rows: [{ engagementId: "e", quarter: "Q9" }],
      }),
    ).toBeNull();
  });
});
