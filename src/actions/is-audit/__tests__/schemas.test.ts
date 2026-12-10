import { describe, it, expect } from "vitest";
import {
  ApplicationSchema,
  ChecklistResponseSchema,
  PlanDrillSchema,
  VendorAssessmentSchema,
} from "../schemas";

describe("ApplicationSchema", () => {
  const base = {
    appName: "Finacle CBS",
    appType: "CBS",
    hostingType: "MANAGED_SERVICE",
    criticality: "CRITICAL",
    dataClassification: "RESTRICTED",
    internetFacing: false,
    visitorialRights: true,
  } as const;

  it("normalises blank optional text and dates to null", () => {
    const parsed = ApplicationSchema.parse({
      ...base,
      vendor: "  ",
      lastIsAuditDate: "",
    });
    expect(parsed.vendor).toBeNull();
    expect(parsed.lastIsAuditDate).toBeNull();
  });

  it("parses an ISO date as UTC midnight", () => {
    const parsed = ApplicationSchema.parse({
      ...base,
      lastIsAuditDate: "2026-04-15",
    });
    expect(parsed.lastIsAuditDate?.toISOString()).toBe(
      "2026-04-15T00:00:00.000Z",
    );
  });

  it("rejects an unknown application type or hosting", () => {
    expect(
      ApplicationSchema.safeParse({ ...base, appType: "SPREADSHEET" }).success,
    ).toBe(false);
    expect(
      ApplicationSchema.safeParse({ ...base, hostingType: "MAINFRAME" })
        .success,
    ).toBe(false);
  });
});

describe("VendorAssessmentSchema", () => {
  it("defaults unanswered factors to null (unknown)", () => {
    const parsed = VendorAssessmentSchema.parse({
      vendorName: "Acme Tech",
      applicationId: null,
      slaCompliance: null,
    });
    expect(parsed.rightToAudit).toBeNull();
    expect(parsed.subcontracting).toBeNull();
  });

  it("bounds SLA compliance to a percentage", () => {
    expect(
      VendorAssessmentSchema.safeParse({
        vendorName: "Acme Tech",
        applicationId: null,
        slaCompliance: 120,
      }).success,
    ).toBe(false);
  });
});

describe("PlanDrillSchema", () => {
  it("requires a positive RTO target", () => {
    expect(
      PlanDrillSchema.safeParse({
        applicationId: "7b0c1c1e-8a7e-4c51-9a50-2f1b3c4d5e6f",
        drillType: "FULL_SWITCHOVER",
        plannedDate: "2027-01-10",
        rtoTargetMinutes: 0,
        rpoTargetMinutes: 15,
      }).success,
    ).toBe(false);
  });
});

describe("ChecklistResponseSchema", () => {
  it("accepts only the four responses", () => {
    const base = {
      checklistId: "7b0c1c1e-8a7e-4c51-9a50-2f1b3c4d5e6f",
      code: "CBS-01",
    };
    expect(
      ChecklistResponseSchema.safeParse({ ...base, response: "PARTIAL" })
        .success,
    ).toBe(true);
    expect(
      ChecklistResponseSchema.safeParse({ ...base, response: "MAYBE" }).success,
    ).toBe(false);
  });
});
