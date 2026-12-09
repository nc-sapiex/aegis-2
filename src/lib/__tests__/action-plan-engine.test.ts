import { describe, expect, it } from "vitest";
import {
  ageingBucket,
  ageInDays,
  daysOverdue,
  derivePlanStatus,
  deriveProgressStatus,
  effectiveDueDate,
  formatIssueCode,
  isMilestoneOverdue,
  isPlanOverdue,
  nextIssueSeq,
  planCompletion,
  remainingWeight,
  summariseBoard,
  summariseIssueClosure,
  validateMilestoneWeights,
  type MilestoneInput,
  type PlanInput,
} from "../action-plan-engine";

const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const m = (
  weightPct: number,
  status: MilestoneInput["status"],
  targetDate = D("2026-12-31"),
): MilestoneInput => ({ weightPct, status, targetDate });

describe("validateMilestoneWeights", () => {
  it("accepts an empty list and weights summing to 100", () => {
    expect(validateMilestoneWeights([])).toEqual({ valid: true });
    expect(
      validateMilestoneWeights([m(40, "PENDING"), m(60, "COMPLETED")]),
    ).toEqual({
      valid: true,
    });
  });

  it("ignores cancelled milestones in the sum", () => {
    expect(
      validateMilestoneWeights([m(100, "PENDING"), m(30, "CANCELLED")]),
    ).toEqual({ valid: true });
  });

  it("rejects a wrong total, zero, fractional or >100 weights", () => {
    expect(
      validateMilestoneWeights([m(40, "PENDING"), m(50, "PENDING")]).valid,
    ).toBe(false);
    expect(
      validateMilestoneWeights([m(0, "PENDING"), m(100, "PENDING")]).valid,
    ).toBe(false);
    expect(
      validateMilestoneWeights([m(50.5, "PENDING"), m(49.5, "PENDING")]).valid,
    ).toBe(false);
    expect(validateMilestoneWeights([m(101, "PENDING")]).valid).toBe(false);
  });

  it("remainingWeight is what is left to allocate", () => {
    expect(remainingWeight([m(30, "PENDING"), m(20, "CANCELLED")])).toBe(70);
    expect(remainingWeight([m(100, "PENDING")])).toBe(0);
  });
});

describe("plan completion and status", () => {
  it("is the completed share of active weight", () => {
    const plan: PlanInput = {
      status: "IN_PROGRESS",
      milestones: [m(25, "COMPLETED"), m(25, "IN_PROGRESS"), m(50, "PENDING")],
    };
    expect(planCompletion(plan)).toBe(25);
    expect(derivePlanStatus(plan)).toBe("IN_PROGRESS");
  });

  it("renormalises over non-cancelled weight", () => {
    const plan: PlanInput = {
      status: "IN_PROGRESS",
      milestones: [m(60, "COMPLETED"), m(40, "CANCELLED")],
    };
    expect(planCompletion(plan)).toBe(100);
    expect(derivePlanStatus(plan)).toBe("COMPLETED");
  });

  it("a plan without milestones is 0 until marked complete", () => {
    expect(planCompletion({ status: "IN_PROGRESS", milestones: [] })).toBe(0);
    expect(planCompletion({ status: "COMPLETED", milestones: [] })).toBe(100);
    expect(derivePlanStatus({ status: "IN_PROGRESS", milestones: [] })).toBe(
      "IN_PROGRESS",
    );
  });

  it("a cancelled plan stays cancelled at 0%", () => {
    const plan: PlanInput = {
      status: "CANCELLED",
      milestones: [m(100, "COMPLETED")],
    };
    expect(planCompletion(plan)).toBe(0);
    expect(derivePlanStatus(plan)).toBe("CANCELLED");
  });

  it("all-pending milestones mean not started", () => {
    expect(
      derivePlanStatus({
        status: "IN_PROGRESS",
        milestones: [m(100, "PENDING")],
      }),
    ).toBe("NOT_STARTED");
  });
});

describe("summariseIssueClosure and deriveProgressStatus", () => {
  const done: PlanInput = {
    status: "COMPLETED",
    milestones: [m(100, "COMPLETED")],
  };
  const half: PlanInput = {
    status: "IN_PROGRESS",
    milestones: [m(50, "COMPLETED"), m(50, "PENDING")],
  };
  const fresh: PlanInput = {
    status: "NOT_STARTED",
    milestones: [m(100, "PENDING")],
  };
  const cancelled: PlanInput = { status: "CANCELLED", milestones: [] };

  it("no active plans → OPEN", () => {
    const s = summariseIssueClosure([cancelled]);
    expect(s).toMatchObject({
      totalPlans: 1,
      activePlans: 0,
      readyForClosure: false,
    });
    expect(deriveProgressStatus("ACTION_PLANNED", s)).toBe("OPEN");
  });

  it("plans with no progress → ACTION_PLANNED", () => {
    const s = summariseIssueClosure([fresh]);
    expect(s.anyProgress).toBe(false);
    expect(deriveProgressStatus("OPEN", s)).toBe("ACTION_PLANNED");
  });

  it("progress but nothing complete → IN_PROGRESS", () => {
    const s = summariseIssueClosure([half, fresh]);
    expect(s.completionPct).toBe(25);
    expect(deriveProgressStatus("ACTION_PLANNED", s)).toBe("IN_PROGRESS");
  });

  it("one plan complete of two → PARTIALLY_CLOSED, not ready", () => {
    const s = summariseIssueClosure([done, half]);
    expect(s).toMatchObject({
      completedPlans: 1,
      completionPct: 75,
      readyForClosure: false,
    });
    expect(deriveProgressStatus("IN_PROGRESS", s)).toBe("PARTIALLY_CLOSED");
  });

  it("every active plan complete → ready for closure (cancelled ignored)", () => {
    const s = summariseIssueClosure([done, cancelled]);
    expect(s).toMatchObject({ completionPct: 100, readyForClosure: true });
    expect(deriveProgressStatus("IN_PROGRESS", s)).toBe("PARTIALLY_CLOSED");
  });

  it("never moves a terminal issue", () => {
    const s = summariseIssueClosure([fresh]);
    expect(deriveProgressStatus("CLOSED", s)).toBe("CLOSED");
    expect(deriveProgressStatus("ACCEPTED_RISK", s)).toBe("ACCEPTED_RISK");
  });
});

describe("dates and ageing", () => {
  it("counts whole calendar days past due, ignoring time of day", () => {
    expect(daysOverdue(D("2026-12-01"), new Date("2026-12-01T23:59:00Z"))).toBe(
      0,
    );
    expect(daysOverdue(D("2026-12-01"), new Date("2026-12-02T00:01:00Z"))).toBe(
      1,
    );
    expect(daysOverdue(D("2026-12-10"), D("2026-12-01"))).toBe(0);
    expect(daysOverdue(null, D("2026-12-01"))).toBe(0);
    expect(ageInDays(D("2026-11-01"), D("2026-12-01"))).toBe(30);
  });

  it.each([
    [0, "NOT_DUE"],
    [1, "D1_30"],
    [30, "D1_30"],
    [31, "D31_60"],
    [60, "D31_60"],
    [61, "D61_90"],
    [90, "D61_90"],
    [91, "D90_PLUS"],
  ] as const)("%i days → %s", (days, bucket) => {
    expect(ageingBucket(days)).toBe(bucket);
  });

  it("uses the revised due date when there is one", () => {
    expect(
      effectiveDueDate({ dueDate: D("2026-01-01"), revisedDueDate: null }),
    ).toEqual(D("2026-01-01"));
    const plan = {
      status: "IN_PROGRESS" as const,
      dueDate: D("2026-01-01"),
      revisedDueDate: D("2027-01-01"),
    };
    expect(isPlanOverdue(plan, D("2026-06-01"))).toBe(false);
    expect(
      isPlanOverdue({ ...plan, revisedDueDate: null }, D("2026-06-01")),
    ).toBe(true);
    expect(
      isPlanOverdue(
        { ...plan, status: "COMPLETED", revisedDueDate: null },
        D("2026-06-01"),
      ),
    ).toBe(false);
  });

  it("a milestone is overdue only while open and past its date", () => {
    const asOf = D("2026-12-09");
    expect(isMilestoneOverdue(m(10, "PENDING", D("2026-12-08")), asOf)).toBe(
      true,
    );
    expect(
      isMilestoneOverdue(m(10, "IN_PROGRESS", D("2026-12-09")), asOf),
    ).toBe(false);
    expect(isMilestoneOverdue(m(10, "COMPLETED", D("2026-01-01")), asOf)).toBe(
      false,
    );
    expect(isMilestoneOverdue(m(10, "CANCELLED", D("2026-01-01")), asOf)).toBe(
      false,
    );
  });
});

describe("summariseBoard", () => {
  const asOf = D("2026-12-09");
  it("consolidates open issues by source, severity and ageing", () => {
    const s = summariseBoard(
      [
        {
          source: "RBI_INSPECTION",
          severity: "CRITICAL",
          status: "OPEN",
          dueDate: D("2026-08-01"),
        },
        {
          source: "RBI_INSPECTION",
          severity: "HIGH",
          status: "IN_PROGRESS",
          dueDate: D("2027-01-01"),
        },
        {
          source: "INTERNAL_AUDIT",
          severity: "HIGH",
          status: "PARTIALLY_CLOSED",
          dueDate: D("2026-11-30"),
        },
        {
          source: "STATUTORY_AUDIT",
          severity: "LOW",
          status: "CLOSED",
          dueDate: D("2026-01-01"),
        },
        {
          source: "SELF_ASSESSMENT",
          severity: "MEDIUM",
          status: "ACCEPTED_RISK",
          dueDate: null,
        },
        { source: "legacy", severity: "weird", status: "OPEN", dueDate: null },
      ],
      asOf,
    );
    expect(s.open).toBe(4);
    expect(s.overdue).toBe(2);
    expect(s.bySource.RBI_INSPECTION).toEqual({ open: 2, overdue: 1 });
    expect(s.bySource.INTERNAL_AUDIT).toEqual({ open: 1, overdue: 1 });
    expect(s.bySource.STATUTORY_AUDIT).toEqual({ open: 0, overdue: 0 });
    expect(s.bySource.OTHER).toEqual({ open: 1, overdue: 0 });
    expect(s.bySeverity.HIGH).toEqual({ open: 2, overdue: 1 });
    expect(s.bySeverity.LOW).toEqual({ open: 1, overdue: 0 });
    expect(s.byAgeing).toEqual({
      NOT_DUE: 2,
      D1_30: 1,
      D31_60: 0,
      D61_90: 0,
      D90_PLUS: 1,
    });
    expect(s.severityAgeing.CRITICAL.D90_PLUS).toBe(1);
  });
});

describe("issue code", () => {
  it("formats and advances per year", () => {
    expect(formatIssueCode(2026, 42)).toBe("ISS-2026-0042");
    expect(nextIssueSeq(null, 2026)).toBe(1);
    expect(nextIssueSeq("ISS-2026-0042", 2026)).toBe(43);
    expect(nextIssueSeq("ISS-2025-0042", 2026)).toBe(1);
    expect(nextIssueSeq("garbage", 2026)).toBe(1);
  });
});
