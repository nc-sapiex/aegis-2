import { describe, it, expect } from "vitest";
import {
  ANNUAL_PLAN_TRANSITIONS,
  canTransitionAnnualPlan,
  getAvailableAnnualPlanActions,
  getBlockedAnnualPlanActions,
  isAnnualPlanApproved,
  statusWord,
  type AnnualPlanContext,
} from "@/lib/annual-plan-state-machine";
import type { AnnualPlanStatus } from "@/generated/prisma/enums";

const MAKER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CHECKER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** Every prerequisite met: a different person submitted, plan has work. */
const ctx: AnnualPlanContext = {
  actorId: CHECKER,
  submittedById: MAKER,
  engagementCount: 3,
};

describe("ANNUAL_PLAN_TRANSITIONS", () => {
  it("has an entry for every status", () => {
    expect(Object.keys(ANNUAL_PLAN_TRANSITIONS).sort()).toEqual(
      ["APPROVED", "BOARD_APPROVED", "DRAFT", "SUBMITTED", "SUPERSEDED"].sort(),
    );
  });

  it("SUPERSEDED is terminal", () => {
    expect(ANNUAL_PLAN_TRANSITIONS.SUPERSEDED).toEqual([]);
  });
});

describe("DRAFT → SUBMITTED (submit)", () => {
  it("allowed for AUDIT_MANAGER", () => {
    expect(
      canTransitionAnnualPlan("DRAFT", "SUBMIT", ["AUDIT_MANAGER"], ctx),
    ).toEqual({ allowed: true });
  });

  it("allowed for CAE", () => {
    expect(canTransitionAnnualPlan("DRAFT", "SUBMIT", ["CAE"], ctx)).toEqual({
      allowed: true,
    });
  });

  it("refused for an AUDITOR", () => {
    const result = canTransitionAnnualPlan("DRAFT", "SUBMIT", ["AUDITOR"], ctx);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/lacks required role/);
  });

  it("refused when the plan has no engagements", () => {
    expect(
      canTransitionAnnualPlan("DRAFT", "SUBMIT", ["AUDIT_MANAGER"], {
        ...ctx,
        engagementCount: 0,
      }),
    ).toEqual({
      allowed: false,
      reason: "The plan has no engagements to submit.",
    });
  });
});

describe("SUBMITTED → DRAFT (return)", () => {
  it("allowed for CAE with a reason", () => {
    expect(
      canTransitionAnnualPlan("SUBMITTED", "RETURN", ["CAE"], ctx, {
        returnReason: "Q3 is overloaded; spread the branches.",
      }),
    ).toEqual({ allowed: true });
  });

  it("refused without a reason", () => {
    expect(
      canTransitionAnnualPlan("SUBMITTED", "RETURN", ["CAE"], ctx, {
        returnReason: "   ",
      }),
    ).toEqual({
      allowed: false,
      reason: "Give a reason for returning the plan.",
    });
  });

  it("the submitter may return their own submission", () => {
    expect(
      canTransitionAnnualPlan(
        "SUBMITTED",
        "RETURN",
        ["CAE"],
        { ...ctx, actorId: MAKER },
        { returnReason: "Withdrawn to add BR014." },
      ),
    ).toEqual({ allowed: true });
  });

  it("refused for AUDIT_MANAGER", () => {
    const result = canTransitionAnnualPlan(
      "SUBMITTED",
      "RETURN",
      ["AUDIT_MANAGER"],
      ctx,
      { returnReason: "x" },
    );
    expect(result.allowed).toBe(false);
  });
});

describe("SUBMITTED → APPROVED (approve, maker-checker)", () => {
  it("allowed for a CAE who did not submit", () => {
    expect(
      canTransitionAnnualPlan("SUBMITTED", "APPROVE", ["CAE"], ctx),
    ).toEqual({ allowed: true });
  });

  it("refused for the submitter, even as CAE", () => {
    expect(
      canTransitionAnnualPlan("SUBMITTED", "APPROVE", ["CAE"], {
        ...ctx,
        actorId: MAKER,
      }),
    ).toEqual({
      allowed: false,
      reason: "You submitted this version. Another CAE must approve it.",
    });
  });

  it("refused for AUDIT_MANAGER", () => {
    const result = canTransitionAnnualPlan(
      "SUBMITTED",
      "APPROVE",
      ["AUDIT_MANAGER"],
      ctx,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/CAE/);
  });

  it("role refusal wins over maker-checker for a non-CAE submitter", () => {
    const result = canTransitionAnnualPlan(
      "SUBMITTED",
      "APPROVE",
      ["AUDIT_MANAGER"],
      { ...ctx, actorId: MAKER },
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/lacks required role/);
  });
});

describe("APPROVED → BOARD_APPROVED (record ACB approval)", () => {
  const input = {
    boardResolutionRef: "ACB/2026/14",
    boardApprovedAt: new Date("2026-12-05"),
  };

  it("allowed for CAE with ref and date", () => {
    expect(
      canTransitionAnnualPlan(
        "APPROVED",
        "RECORD_BOARD_APPROVAL",
        ["CAE"],
        ctx,
        input,
      ),
    ).toEqual({ allowed: true });
  });

  it("the approver may record the resolution (no maker-checker here)", () => {
    expect(
      canTransitionAnnualPlan(
        "APPROVED",
        "RECORD_BOARD_APPROVAL",
        ["CAE"],
        { ...ctx, actorId: MAKER },
        input,
      ),
    ).toEqual({ allowed: true });
  });

  it("refused without a resolution reference", () => {
    expect(
      canTransitionAnnualPlan(
        "APPROVED",
        "RECORD_BOARD_APPROVAL",
        ["CAE"],
        ctx,
        { ...input, boardResolutionRef: "" },
      ),
    ).toEqual({
      allowed: false,
      reason: "Enter the ACB resolution reference.",
    });
  });

  it("refused without a date", () => {
    expect(
      canTransitionAnnualPlan(
        "APPROVED",
        "RECORD_BOARD_APPROVAL",
        ["CAE"],
        ctx,
        { ...input, boardApprovedAt: null },
      ),
    ).toEqual({
      allowed: false,
      reason: "Enter the date of the ACB resolution.",
    });
  });

  it("refused with an invalid date", () => {
    const result = canTransitionAnnualPlan(
      "APPROVED",
      "RECORD_BOARD_APPROVAL",
      ["CAE"],
      ctx,
      { ...input, boardApprovedAt: new Date("not a date") },
    );
    expect(result.allowed).toBe(false);
  });

  it("refused for AUDIT_MANAGER", () => {
    const result = canTransitionAnnualPlan(
      "APPROVED",
      "RECORD_BOARD_APPROVAL",
      ["AUDIT_MANAGER"],
      ctx,
      input,
    );
    expect(result.allowed).toBe(false);
  });
});

describe("APPROVED / BOARD_APPROVED → SUPERSEDED (revise)", () => {
  for (const from of ["APPROVED", "BOARD_APPROVED"] as const) {
    it(`${from}: allowed for AUDIT_MANAGER and CAE`, () => {
      expect(
        canTransitionAnnualPlan(from, "REVISE", ["AUDIT_MANAGER"], ctx),
      ).toEqual({ allowed: true });
      expect(canTransitionAnnualPlan(from, "REVISE", ["CAE"], ctx)).toEqual({
        allowed: true,
      });
    });

    it(`${from}: refused for AUDITOR`, () => {
      expect(
        canTransitionAnnualPlan(from, "REVISE", ["AUDITOR"], ctx).allowed,
      ).toBe(false);
    });
  }
});

describe("invalid transitions", () => {
  const invalid: [
    AnnualPlanStatus,
    Parameters<typeof canTransitionAnnualPlan>[1],
  ][] = [
    ["DRAFT", "APPROVE"],
    ["DRAFT", "RETURN"],
    ["DRAFT", "RECORD_BOARD_APPROVAL"],
    ["DRAFT", "REVISE"],
    ["SUBMITTED", "SUBMIT"],
    ["SUBMITTED", "RECORD_BOARD_APPROVAL"],
    ["SUBMITTED", "REVISE"],
    ["APPROVED", "SUBMIT"],
    ["APPROVED", "APPROVE"],
    ["APPROVED", "RETURN"],
    ["BOARD_APPROVED", "RECORD_BOARD_APPROVAL"],
    ["BOARD_APPROVED", "APPROVE"],
    ["SUPERSEDED", "REVISE"],
    ["SUPERSEDED", "SUBMIT"],
  ];

  for (const [from, action] of invalid) {
    it(`${from} cannot ${action}`, () => {
      const result = canTransitionAnnualPlan(from, action, ["CAE"], ctx, {
        returnReason: "x",
        boardResolutionRef: "x",
        boardApprovedAt: new Date("2026-12-01"),
      });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.reason).toMatch(/cannot be/);
    });
  }
});

describe("getAvailableAnnualPlanActions", () => {
  it("offers Return but not Approve to a CAE viewing their own submission", () => {
    expect(
      getAvailableAnnualPlanActions("SUBMITTED", ["CAE"], {
        ...ctx,
        actorId: MAKER,
      }).map((a) => a.action),
    ).toEqual(["RETURN"]);
  });

  it("offers Approve and Return to another CAE, ignoring the reason input", () => {
    expect(
      getAvailableAnnualPlanActions("SUBMITTED", ["CAE"], ctx).map(
        (a) => a.action,
      ),
    ).toEqual(["APPROVE", "RETURN"]);
  });

  it("offers nothing on SUBMITTED to an AUDIT_MANAGER", () => {
    expect(
      getAvailableAnnualPlanActions("SUBMITTED", ["AUDIT_MANAGER"], ctx),
    ).toEqual([]);
  });

  it("offers Record ACB approval and Revise on APPROVED to a CAE", () => {
    expect(
      getAvailableAnnualPlanActions("APPROVED", ["CAE"], ctx).map(
        (a) => a.action,
      ),
    ).toEqual(["RECORD_BOARD_APPROVAL", "REVISE"]);
  });

  it("offers nothing on an empty DRAFT", () => {
    expect(
      getAvailableAnnualPlanActions("DRAFT", ["AUDIT_MANAGER"], {
        ...ctx,
        engagementCount: 0,
      }),
    ).toEqual([]);
  });
});

describe("getBlockedAnnualPlanActions", () => {
  it("names the maker-checker reason for the submitter", () => {
    expect(
      getBlockedAnnualPlanActions("SUBMITTED", ["CAE"], {
        ...ctx,
        actorId: MAKER,
      }),
    ).toEqual([
      {
        action: "APPROVE",
        to: "APPROVED",
        label: "Approve",
        reason: "You submitted this version. Another CAE must approve it.",
      },
    ]);
  });

  it("names the empty-plan reason on DRAFT", () => {
    expect(
      getBlockedAnnualPlanActions("DRAFT", ["AUDIT_MANAGER"], {
        ...ctx,
        engagementCount: 0,
      }).map((b) => b.reason),
    ).toEqual(["The plan has no engagements to submit."]);
  });

  it("does not list actions the user holds no role for", () => {
    expect(
      getBlockedAnnualPlanActions("SUBMITTED", ["AUDITOR"], {
        ...ctx,
        actorId: MAKER,
      }),
    ).toEqual([]);
  });
});

describe("isAnnualPlanApproved / statusWord", () => {
  it("treats APPROVED and BOARD_APPROVED as approved", () => {
    expect(isAnnualPlanApproved("APPROVED")).toBe(true);
    expect(isAnnualPlanApproved("BOARD_APPROVED")).toBe(true);
    expect(isAnnualPlanApproved("DRAFT")).toBe(false);
    expect(isAnnualPlanApproved("SUBMITTED")).toBe(false);
    expect(isAnnualPlanApproved("SUPERSEDED")).toBe(false);
  });

  it("has a state word per status", () => {
    expect(statusWord("BOARD_APPROVED")).toBe("ACB approved");
    expect(statusWord("DRAFT")).toBe("Draft");
  });
});
