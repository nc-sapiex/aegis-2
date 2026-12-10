import { describe, it, expect } from "vitest";
import {
  ATR_ACTIONS,
  ATR_TRANSITIONS,
  availableAtrActions,
  evaluateAtrTransition,
  isAtrEditable,
  isAtrPending,
  type AtrRecord,
} from "../atr-state-machine";
import { getPermissions, Role, type Permission } from "../permissions";

const MAKER = "user-maker";
const CHECKER = "user-checker";

const CAE = getPermissions([Role.CAE]);
const MANAGER = getPermissions([Role.AUDIT_MANAGER]);
const CCO = getPermissions([Role.CCO]);

function rec(atrStatus: string, overrides: Partial<AtrRecord> = {}): AtrRecord {
  return {
    atrStatus,
    atrText: "Sanction files completed; staff accountability fixed.",
    atrPreparedById: MAKER,
    ...overrides,
  };
}

describe("ATR state machine — happy path", () => {
  it("walks draft → under review → CAE approved → submitted → accepted", () => {
    const steps: [
      string,
      (typeof ATR_ACTIONS)[number],
      string,
      Permission[],
    ][] = [
      ["DRAFT", "submit_for_review", MAKER, MANAGER],
      ["UNDER_REVIEW", "approve", CHECKER, CAE],
      ["CAE_APPROVED", "submit_to_authority", CHECKER, CAE],
      ["SUBMITTED", "accept", MAKER, MANAGER],
    ];
    const expected = ["UNDER_REVIEW", "CAE_APPROVED", "SUBMITTED", "ACCEPTED"];
    steps.forEach(([from, action, actorId, permissions], i) => {
      const result = evaluateAtrTransition({
        record: rec(from),
        action,
        actorId,
        permissions,
        input: {
          submissionDate: new Date("2026-12-01"),
          submissionReference: "UCB/ATR/2026/14",
        },
      });
      expect(result).toEqual({ allowed: true, to: expected[i] });
    });
  });

  it("reopens a submitted ATR on RBI comments and lets it go round again", () => {
    expect(
      evaluateAtrTransition({
        record: rec("SUBMITTED"),
        action: "reopen",
        actorId: MAKER,
        permissions: MANAGER,
        input: { comment: "RO wants branch-wise evidence." },
      }),
    ).toEqual({ allowed: true, to: "REOPENED" });

    expect(
      evaluateAtrTransition({
        record: rec("REOPENED"),
        action: "submit_for_review",
        actorId: MAKER,
        permissions: MANAGER,
      }),
    ).toEqual({ allowed: true, to: "UNDER_REVIEW" });
  });

  it("returns an ATR under review to draft with a remark", () => {
    expect(
      evaluateAtrTransition({
        record: rec("UNDER_REVIEW"),
        action: "return_to_draft",
        actorId: CHECKER,
        permissions: CAE,
        input: { comment: "Quote the circular." },
      }),
    ).toEqual({ allowed: true, to: "DRAFT" });
  });
});

describe("ATR state machine — refusals", () => {
  it("blocks the preparer from approving their own ATR (maker-checker)", () => {
    const result = evaluateAtrTransition({
      record: rec("UNDER_REVIEW"),
      action: "approve",
      actorId: MAKER,
      permissions: CAE,
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/prepared/);
  });

  it("blocks the preparer from returning their own ATR", () => {
    const result = evaluateAtrTransition({
      record: rec("UNDER_REVIEW"),
      action: "return_to_draft",
      actorId: MAKER,
      permissions: CAE,
      input: { comment: "x" },
    });
    expect(result.allowed).toBe(false);
  });

  it("only CAE holds approval", () => {
    expect(CAE).toContain("regulatory:atr_approve");
    expect(MANAGER).not.toContain("regulatory:atr_approve");
    expect(CCO).not.toContain("regulatory:atr_approve");
    const result = evaluateAtrTransition({
      record: rec("UNDER_REVIEW"),
      action: "approve",
      actorId: CHECKER,
      permissions: MANAGER,
    });
    expect(result.allowed).toBe(false);
  });

  it("refuses an action from the wrong state", () => {
    const result = evaluateAtrTransition({
      record: rec("DRAFT"),
      action: "approve",
      actorId: CHECKER,
      permissions: CAE,
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/draft/);
  });

  it("refuses an unknown stored status", () => {
    const result = evaluateAtrTransition({
      record: rec("FURTHER_INFO"),
      action: "submit_for_review",
      actorId: MAKER,
      permissions: MANAGER,
    });
    expect(result.allowed).toBe(false);
  });

  it("needs ATR text before review", () => {
    const result = evaluateAtrTransition({
      record: rec("DRAFT", { atrText: "   " }),
      action: "submit_for_review",
      actorId: MAKER,
      permissions: MANAGER,
    });
    expect(result.allowed).toBe(false);
  });

  it("needs RBI comments to reopen", () => {
    const result = evaluateAtrTransition({
      record: rec("SUBMITTED"),
      action: "reopen",
      actorId: MAKER,
      permissions: MANAGER,
      input: { comment: "" },
    });
    expect(result.allowed).toBe(false);
  });

  it("needs a submission date and reference to record submission", () => {
    const noDate = evaluateAtrTransition({
      record: rec("CAE_APPROVED"),
      action: "submit_to_authority",
      actorId: CHECKER,
      permissions: CCO,
      input: { submissionReference: "REF/1" },
    });
    expect(noDate.allowed).toBe(false);
    const noRef = evaluateAtrTransition({
      record: rec("CAE_APPROVED"),
      action: "submit_to_authority",
      actorId: CHECKER,
      permissions: CCO,
      input: {
        submissionDate: new Date("2026-12-01"),
        submissionReference: " ",
      },
    });
    expect(noRef.allowed).toBe(false);
    const invalidDate = evaluateAtrTransition({
      record: rec("CAE_APPROVED"),
      action: "submit_to_authority",
      actorId: CHECKER,
      permissions: CCO,
      input: { submissionDate: new Date("nope"), submissionReference: "R" },
    });
    expect(invalidDate.allowed).toBe(false);
  });

  it("an accepted ATR is terminal", () => {
    for (const action of ATR_ACTIONS) {
      const result = evaluateAtrTransition({
        record: rec("ACCEPTED"),
        action,
        actorId: CHECKER,
        permissions: CAE,
        input: {
          comment: "x",
          submissionDate: new Date(),
          submissionReference: "x",
        },
      });
      expect(result.allowed).toBe(false);
    }
  });
});

describe("ATR helpers", () => {
  it("every transition targets a status different from its sources", () => {
    for (const rule of Object.values(ATR_TRANSITIONS)) {
      expect(rule.from).not.toContain(rule.to);
    }
  });

  it("text is editable only in draft and reopened", () => {
    expect(isAtrEditable("DRAFT")).toBe(true);
    expect(isAtrEditable("REOPENED")).toBe(true);
    expect(isAtrEditable("UNDER_REVIEW")).toBe(false);
    expect(isAtrEditable("SUBMITTED")).toBe(false);
  });

  it("pending means the bank still owes a response", () => {
    expect(isAtrPending("CAE_APPROVED")).toBe(true);
    expect(isAtrPending("SUBMITTED")).toBe(false);
    expect(isAtrPending("ACCEPTED")).toBe(false);
  });

  it("lists available actions for the buttons", () => {
    expect(
      availableAtrActions({
        record: rec("UNDER_REVIEW"),
        actorId: CHECKER,
        permissions: CAE,
      }),
    ).toEqual(["return_to_draft", "approve"]);
    expect(
      availableAtrActions({
        record: rec("UNDER_REVIEW"),
        actorId: MAKER,
        permissions: CAE,
      }),
    ).toEqual([]);
    expect(
      availableAtrActions({
        record: rec("SUBMITTED"),
        actorId: MAKER,
        permissions: CCO,
      }),
    ).toEqual(["reopen", "accept"]);
  });
});
