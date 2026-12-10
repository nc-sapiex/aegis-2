import { describe, it, expect } from "vitest";
import {
  ATR_EXPORT_COLUMNS,
  buildAtrExportRecords,
  formatCalendarDate,
  type AtrExportSourceRow,
} from "../atr-export";

const ROW: AtrExportSourceRow = {
  source: "RBI_INSPECTION",
  referenceNo: "RBI/MUM/2026/INS-07",
  paraNo: "2.1",
  riskCategory: "CREDIT",
  severity: "HIGH",
  description: "Valuation reports missing in housing loans.",
  dateReceived: new Date("2026-09-01T00:00:00Z"),
  responseDueDate: new Date("2026-10-01T00:00:00Z"),
  atrStatus: "UNDER_REVIEW",
  atrText: "Valuations obtained for all 14 accounts.",
  atrApprovedAt: null,
  submittedAt: null,
  submissionReference: null,
  acceptedAt: null,
  rbiComments: null,
  paraActions: [
    {
      description: "Obtain valuation reports",
      ownerDepartment: "CREDIT",
      status: "IN_PROGRESS",
      targetDate: new Date("2026-12-31T00:00:00Z"),
      ownerBranch: { name: "Shivajinagar" },
      ownerUser: null,
    },
  ],
};

describe("ATR export", () => {
  it("formats calendar dates in UTC", () => {
    expect(formatCalendarDate(new Date("2026-12-09T00:00:00Z"))).toBe(
      "09 Dec 2026",
    );
    expect(formatCalendarDate(null)).toBe("");
  });

  it("builds a display row with ageing, overdue and the action owners", () => {
    const [rec] = buildAtrExportRecords(
      [ROW],
      new Date("2026-12-09T08:00:00Z"),
    );
    expect(rec).toMatchObject({
      source: "RBI inspection",
      paraNo: "2.1",
      riskCategory: "Credit",
      ageDays: 99,
      ageingBand: "91–180 days",
      overdue: "69 days",
      atrStatus: "Under review",
      actions:
        "Credit / Shivajinagar: Obtain valuation reports (In progress, target 31 Dec 2026)",
    });
  });

  it("has a column for every record key", () => {
    const [rec] = buildAtrExportRecords([ROW], new Date("2026-12-09"));
    expect(ATR_EXPORT_COLUMNS.map((c) => c.key).sort()).toEqual(
      Object.keys(rec).sort(),
    );
  });
});
