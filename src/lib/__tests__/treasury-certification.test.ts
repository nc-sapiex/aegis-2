import { describe, it, expect } from "vitest";
import {
  CERTIFICATION_CHECKLIST,
  checkCertificationTransition,
  checklistProblems,
  emptyChecklist,
  nextStatus,
  normaliseChecklist,
} from "@/lib/treasury-certification";

function answered(answer: "YES" | "NO" | "NA" = "YES", remark = "") {
  return emptyChecklist().map((e) => ({ ...e, answer, remark }));
}

describe("checklist", () => {
  it("starts with every item unanswered", () => {
    const list = emptyChecklist();
    expect(list).toHaveLength(CERTIFICATION_CHECKLIST.length);
    expect(checklistProblems(list)).toHaveLength(list.length);
  });

  it("needs a remark on every No", () => {
    expect(checklistProblems(answered("NO"))).toHaveLength(
      CERTIFICATION_CHECKLIST.length,
    );
    expect(checklistProblems(answered("NO", "Two scrips with RO"))).toEqual([]);
    expect(checklistProblems(answered("NA"))).toEqual([]);
  });

  it("normalises stored JSON, dropping unknown keys and bad answers", () => {
    const list = normaliseChecklist([
      { key: "sgl_csgl_reconciled", answer: "YES", remark: "ok" },
      { key: "retired_item", answer: "YES" },
      { key: "non_slr_within_cap", answer: "MAYBE" },
      "junk",
    ]);
    expect(list.map((e) => e.key)).toEqual(
      CERTIFICATION_CHECKLIST.map((i) => i.key),
    );
    expect(list[0]).toEqual({
      key: "sgl_csgl_reconciled",
      answer: "YES",
      remark: "ok",
    });
    expect(list.find((e) => e.key === "non_slr_within_cap")?.answer).toBeNull();
    expect(normaliseChecklist(null)).toEqual(emptyChecklist());
  });
});

describe("checkCertificationTransition", () => {
  const auditor = { userId: "u-aud", roles: ["CONCURRENT_AUDITOR" as const] };
  const cae = { userId: "u-cae", roles: ["CAE" as const] };
  const manager = { userId: "u-mgr", roles: ["AUDIT_MANAGER" as const] };

  it("lets the concurrent auditor certify a draft", () => {
    expect(
      checkCertificationTransition("certify", auditor, {
        status: "DRAFT",
        certifiedById: null,
      }),
    ).toEqual({ ok: true });
  });

  it("refuses certify without treasury:certify or from a non-draft", () => {
    expect(
      checkCertificationTransition("certify", manager, {
        status: "DRAFT",
        certifiedById: null,
      }).ok,
    ).toBe(false);
    expect(
      checkCertificationTransition("certify", auditor, {
        status: "CERTIFIED",
        certifiedById: "u-aud",
      }).ok,
    ).toBe(false);
  });

  it("lets only the CAE review, and not their own certificate", () => {
    const subject = { status: "CERTIFIED" as const, certifiedById: "u-aud" };
    expect(checkCertificationTransition("review", cae, subject)).toEqual({
      ok: true,
    });
    expect(checkCertificationTransition("review", auditor, subject).ok).toBe(
      false,
    );
    expect(
      checkCertificationTransition("return", cae, {
        status: "CERTIFIED",
        certifiedById: "u-cae",
      }).ok,
    ).toBe(false);
  });

  it("refuses review of a draft", () => {
    expect(
      checkCertificationTransition("review", cae, {
        status: "DRAFT",
        certifiedById: null,
      }).ok,
    ).toBe(false);
  });

  it("maps transitions to statuses", () => {
    expect(nextStatus("certify")).toBe("CERTIFIED");
    expect(nextStatus("review")).toBe("REVIEWED");
    expect(nextStatus("return")).toBe("DRAFT");
  });
});
