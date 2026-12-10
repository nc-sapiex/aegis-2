import { describe, expect, it } from "vitest";
import {
  canRequestClosure,
  canTransitionIssue,
  isTerminalIssueStatus,
  ISSUE_STATUSES,
  MIN_RISK_JUSTIFICATION,
  type IssueTransitionContext,
} from "../issue-state-machine";

const MAKER = "11111111-1111-1111-1111-111111111111";
const CHECKER = "22222222-2222-2222-2222-222222222222";
const OWNER = "33333333-3333-3333-3333-333333333333";

function ctx(
  over: Partial<IssueTransitionContext> = {},
): IssueTransitionContext {
  return {
    actorId: CHECKER,
    canManage: true,
    canAcceptRisk: false,
    ownerId: OWNER,
    closureRequestedById: MAKER,
    readyForClosure: true,
    justification: null,
    ...over,
  };
}

describe("issue state machine — progress", () => {
  it.each([
    ["OPEN", "ACTION_PLANNED"],
    ["ACTION_PLANNED", "IN_PROGRESS"],
    ["IN_PROGRESS", "PARTIALLY_CLOSED"],
    ["PARTIALLY_CLOSED", "IN_PROGRESS"],
    ["ACTION_PLANNED", "OPEN"],
  ] as const)("%s → %s is allowed for a manager", (from, to) => {
    expect(canTransitionIssue(from, to, ctx())).toEqual({ allowed: true });
  });

  it("refuses a progress move without issue:manage", () => {
    const r = canTransitionIssue(
      "OPEN",
      "ACTION_PLANNED",
      ctx({ canManage: false }),
    );
    expect(r.allowed).toBe(false);
  });

  it("refuses OPEN → IN_PROGRESS (must plan first)", () => {
    expect(canTransitionIssue("OPEN", "IN_PROGRESS", ctx()).allowed).toBe(
      false,
    );
  });

  it("refuses a no-op move", () => {
    expect(canTransitionIssue("OPEN", "OPEN", ctx()).allowed).toBe(false);
  });
});

describe("issue state machine — closure maker-checker", () => {
  it("lets a different user approve a requested closure", () => {
    expect(canTransitionIssue("PARTIALLY_CLOSED", "CLOSED", ctx())).toEqual({
      allowed: true,
    });
  });

  it("refuses the requester approving their own closure", () => {
    const r = canTransitionIssue(
      "PARTIALLY_CLOSED",
      "CLOSED",
      ctx({ actorId: MAKER }),
    );
    expect(r).toEqual({
      allowed: false,
      reason: expect.stringContaining("requested closure of"),
    });
  });

  it("refuses the issue owner verifying their own remediation", () => {
    const r = canTransitionIssue(
      "PARTIALLY_CLOSED",
      "CLOSED",
      ctx({ actorId: OWNER }),
    );
    expect(r.allowed).toBe(false);
  });

  it("refuses closure with no request pending", () => {
    const r = canTransitionIssue(
      "PARTIALLY_CLOSED",
      "CLOSED",
      ctx({ closureRequestedById: null }),
    );
    expect(r.allowed).toBe(false);
  });

  it("refuses closure while a plan is still open", () => {
    const r = canTransitionIssue(
      "IN_PROGRESS",
      "CLOSED",
      ctx({ readyForClosure: false }),
    );
    expect(r.allowed).toBe(false);
  });

  it("refuses closing an OPEN issue", () => {
    expect(canTransitionIssue("OPEN", "CLOSED", ctx()).allowed).toBe(false);
  });

  it("an issue with no owner needs only a distinct checker", () => {
    expect(
      canTransitionIssue("PARTIALLY_CLOSED", "CLOSED", ctx({ ownerId: null })),
    ).toEqual({ allowed: true });
  });
});

describe("issue state machine — risk acceptance", () => {
  const justification = "x".repeat(MIN_RISK_JUSTIFICATION);

  it("allows issue:accept_risk with a justification from any open state", () => {
    for (const from of [
      "OPEN",
      "ACTION_PLANNED",
      "IN_PROGRESS",
      "PARTIALLY_CLOSED",
    ] as const) {
      expect(
        canTransitionIssue(
          from,
          "ACCEPTED_RISK",
          ctx({ canAcceptRisk: true, canManage: false, justification }),
        ),
      ).toEqual({ allowed: true });
    }
  });

  it("refuses without issue:accept_risk", () => {
    const r = canTransitionIssue(
      "OPEN",
      "ACCEPTED_RISK",
      ctx({ canAcceptRisk: false, justification }),
    );
    expect(r.allowed).toBe(false);
  });

  it("refuses a short or blank justification", () => {
    for (const j of [null, "", "   too short   "]) {
      const r = canTransitionIssue(
        "OPEN",
        "ACCEPTED_RISK",
        ctx({ canAcceptRisk: true, justification: j }),
      );
      expect(r.allowed).toBe(false);
    }
  });
});

describe("issue state machine — terminal states", () => {
  it("CLOSED and ACCEPTED_RISK are terminal", () => {
    expect(ISSUE_STATUSES.filter(isTerminalIssueStatus)).toEqual([
      "CLOSED",
      "ACCEPTED_RISK",
    ]);
  });

  it("nothing leaves a terminal state", () => {
    for (const from of ["CLOSED", "ACCEPTED_RISK"] as const) {
      for (const to of ISSUE_STATUSES) {
        expect(
          canTransitionIssue(
            from,
            to,
            ctx({ canAcceptRisk: true, justification: "x".repeat(40) }),
          ).allowed,
        ).toBe(false);
      }
    }
  });
});

describe("canRequestClosure", () => {
  const base = {
    canManage: true,
    readyForClosure: true,
    closureRequestedById: null,
  };

  it("allows a manager once every plan is complete", () => {
    expect(canRequestClosure("PARTIALLY_CLOSED", base)).toEqual({
      allowed: true,
    });
  });

  it("refuses when plans are incomplete, already requested, or not permitted", () => {
    expect(
      canRequestClosure("IN_PROGRESS", { ...base, readyForClosure: false })
        .allowed,
    ).toBe(false);
    expect(
      canRequestClosure("PARTIALLY_CLOSED", {
        ...base,
        closureRequestedById: MAKER,
      }).allowed,
    ).toBe(false);
    expect(
      canRequestClosure("PARTIALLY_CLOSED", { ...base, canManage: false })
        .allowed,
    ).toBe(false);
  });

  it("refuses from OPEN and terminal states", () => {
    expect(canRequestClosure("OPEN", base).allowed).toBe(false);
    expect(canRequestClosure("CLOSED", base).allowed).toBe(false);
    expect(canRequestClosure("ACCEPTED_RISK", base).allowed).toBe(false);
  });
});
