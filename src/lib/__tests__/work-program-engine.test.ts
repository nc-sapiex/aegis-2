import { describe, expect, it } from "vitest";
import {
  appliesToBranchType,
  canRaiseObservation,
  isHttpUrl,
  selectProceduresForEngagement,
  summarizeWorkProgram,
  validateWorkProgramUpdate,
  type LibraryControl,
  type WorkProgramUpdate,
} from "../work-program-engine";

function control(
  id: string,
  overrides: Partial<LibraryControl> = {},
): LibraryControl {
  return {
    id,
    processArea: "CASH_OPS",
    isActive: true,
    isKeyControl: false,
    auditAreaId: null,
    branchTypes: [],
    procedures: [{ id: `${id}-p1`, isActive: true }],
    ...overrides,
  };
}

const base = {
  processAreas: [] as string[],
  branchType: "Branch",
  auditAreaId: null,
  existingProcedureIds: [] as string[],
};

describe("appliesToBranchType", () => {
  it("treats an empty list as every branch", () => {
    expect(appliesToBranchType([], null)).toBe(true);
  });
  it("matches case-insensitively and rejects a missing branch type", () => {
    expect(appliesToBranchType(["Head Office"], "head office")).toBe(true);
    expect(appliesToBranchType(["Head Office"], "Branch")).toBe(false);
    expect(appliesToBranchType(["Branch"], null)).toBe(false);
  });
});

describe("selectProceduresForEngagement", () => {
  it("takes every active procedure of in-scope controls when no area is chosen", () => {
    const res = selectProceduresForEngagement(
      [
        control("a", {
          procedures: [
            { id: "a-p1", isActive: true },
            { id: "a-p2", isActive: false },
          ],
        }),
        control("b", { isActive: false }),
      ],
      base,
    );
    expect(res.procedureIds).toEqual(["a-p1"]);
    expect(res.controlIds).toEqual(["a"]);
  });

  it("filters by process area and pulls in key controls as mandatory", () => {
    const res = selectProceduresForEngagement(
      [
        control("cash"),
        control("lend", { processArea: "LENDING" }),
        control("kyc", { processArea: "KYC_AML", isKeyControl: true }),
      ],
      { ...base, processAreas: ["cash_ops"] },
    );
    expect(res.controlIds).toEqual(["cash", "kyc"]);
    expect(res.mandatoryKeyControlIds).toEqual(["kyc"]);
  });

  it("does not pull in a key control that misses the branch type", () => {
    const res = selectProceduresForEngagement(
      [control("ho", { isKeyControl: true, branchTypes: ["Head Office"] })],
      { ...base, processAreas: ["LENDING"] },
    );
    expect(res.procedureIds).toEqual([]);
  });

  it("excludes controls tied to a different audit area", () => {
    const res = selectProceduresForEngagement(
      [
        control("same", { auditAreaId: "area-1" }),
        control("other", { auditAreaId: "area-2" }),
        control("none"),
      ],
      { ...base, auditAreaId: "area-1" },
    );
    expect(res.controlIds).toEqual(["same", "none"]);
  });

  it("is idempotent: existing procedures are skipped and never duplicated", () => {
    const controls = [control("a"), control("b")];
    const first = selectProceduresForEngagement(controls, base);
    const second = selectProceduresForEngagement(controls, {
      ...base,
      existingProcedureIds: first.procedureIds,
    });
    expect(first.procedureIds).toEqual(["a-p1", "b-p1"]);
    expect(second.procedureIds).toEqual([]);
    expect(second.controlIds).toEqual([]);
  });
});

describe("validateWorkProgramUpdate", () => {
  const ok: WorkProgramUpdate = {
    status: "COMPLETED",
    result: "EFFECTIVE",
    findings: null,
    workpaperRef: "WP-12",
    actualSampleSize: 25,
  };

  it("accepts a complete effective conclusion", () => {
    expect(validateWorkProgramUpdate(ok)).toEqual({ ok: true });
  });
  it("requires a conclusion to complete", () => {
    expect(validateWorkProgramUpdate({ ...ok, result: null }).ok).toBe(false);
  });
  it("rejects a conclusion on an open item, but allows N/A + not tested", () => {
    expect(validateWorkProgramUpdate({ ...ok, status: "IN_PROGRESS" }).ok).toBe(
      false,
    );
    expect(
      validateWorkProgramUpdate({
        ...ok,
        status: "NOT_APPLICABLE",
        result: "NOT_TESTED",
        workpaperRef: null,
      }).ok,
    ).toBe(true);
  });
  it("requires evidence for a tested conclusion", () => {
    expect(validateWorkProgramUpdate({ ...ok, workpaperRef: " " }).ok).toBe(
      false,
    );
  });
  it("requires a finding for an ineffective conclusion", () => {
    const res = validateWorkProgramUpdate({ ...ok, result: "INEFFECTIVE" });
    expect(res.ok).toBe(false);
    expect(
      validateWorkProgramUpdate({
        ...ok,
        result: "INEFFECTIVE",
        findings: "3 of 25 vouchers unsigned",
      }).ok,
    ).toBe(true);
  });
  it("rejects a negative or fractional sample size", () => {
    expect(validateWorkProgramUpdate({ ...ok, actualSampleSize: -1 }).ok).toBe(
      false,
    );
    expect(validateWorkProgramUpdate({ ...ok, actualSampleSize: 2.5 }).ok).toBe(
      false,
    );
  });
});

describe("canRaiseObservation", () => {
  it("only from a completed ineffective item not yet raised", () => {
    const item = {
      status: "COMPLETED",
      result: "INEFFECTIVE",
      raisedObservationId: null,
    };
    expect(canRaiseObservation(item)).toBe(true);
    expect(canRaiseObservation({ ...item, raisedObservationId: "o1" })).toBe(
      false,
    );
    expect(canRaiseObservation({ ...item, result: "EFFECTIVE" })).toBe(false);
    expect(canRaiseObservation({ ...item, status: "IN_PROGRESS" })).toBe(false);
  });
});

describe("isHttpUrl", () => {
  it("accepts only http and https", () => {
    expect(isHttpUrl("https://dms.bank/wp/12")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("WP-12")).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });
});

describe("summarizeWorkProgram", () => {
  it("counts statuses and conclusions, legacy partial as ineffective", () => {
    expect(
      summarizeWorkProgram([
        { status: "PENDING", result: null },
        { status: "IN_PROGRESS", result: null },
        { status: "COMPLETED", result: "EFFECTIVE" },
        { status: "COMPLETED", result: "PARTIALLY_EFFECTIVE" },
        { status: "NOT_APPLICABLE", result: "NOT_TESTED" },
      ]),
    ).toEqual({
      total: 5,
      pending: 1,
      inProgress: 1,
      completed: 2,
      notApplicable: 1,
      effective: 1,
      ineffective: 1,
      notTested: 1,
    });
  });
});
