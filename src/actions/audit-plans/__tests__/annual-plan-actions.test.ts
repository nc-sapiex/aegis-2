import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
}));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn((s: { user: { id: string; tenantId: string } }) => ({
    kind: "user" as const,
    userId: s.user.id,
    tenantId: s.user.tenantId,
  })),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { submitAnnualPlan } from "../submit-annual-plan";
import { returnAnnualPlan } from "../return-annual-plan";
import { approveAnnualPlan } from "../approve-annual-plan";
import { recordBoardApproval } from "../record-board-approval";
import { reviseAnnualPlan } from "../revise-annual-plan";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import type { Role } from "@/generated/prisma/enums";
import { TENANT_A, USER_A, USER_B, fakeSession } from "@/test/factories";

const PLAN = "71717171-7171-4171-8171-717171717171";
const NEXT_PLAN = "72727272-7272-4272-8272-727272727272";
const CAE_2 = "73737373-7373-4373-8373-737373737373";

type PlanRow = {
  id: string;
  tenantId: string;
  fiscalYear: number;
  version: number;
  status: string;
  submittedById: string | null;
};

function plan(over: Partial<PlanRow> = {}): PlanRow {
  return {
    id: PLAN,
    tenantId: TENANT_A,
    fiscalYear: 2026,
    version: 1,
    status: "DRAFT",
    submittedById: null,
    ...over,
  };
}

const engagement = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: "PLANNED",
  auditType: "RBIA",
  scheduledStartDate: new Date("2026-10-05T00:00:00Z"),
  completionDate: null,
  auditPlan: { quarter: "Q3_OCT_DEC" },
  branch: {
    code: "BR002",
    name: "Kothrud",
    ramScore: "3.5",
    auditFrequency: 12,
  },
  ...over,
});

function makeTx(
  row: PlanRow | null,
  opts: {
    engagements?: unknown[];
    caes?: { id: string }[];
    updateCount?: number;
  } = {},
) {
  return {
    // The FOR UPDATE row lock: one row when the plan is this tenant's.
    $queryRaw: vi.fn().mockResolvedValue(row ? [{ id: row.id }] : []),
    annualAuditPlan: {
      findFirst: vi.fn().mockResolvedValue(row),
      updateMany: vi.fn().mockResolvedValue({ count: opts.updateCount ?? 1 }),
      create: vi.fn().mockResolvedValue({ id: NEXT_PLAN, version: 2 }),
    },
    auditEngagement: {
      findMany: vi.fn().mockResolvedValue(opts.engagements ?? []),
    },
    auditPlan: {
      updateMany: vi.fn().mockResolvedValue({ count: 4 }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue(opts.caes ?? []),
    },
  };
}

function as(userId: string, roles: Role[]) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ userId, roles }) as never,
  );
}

function runTx(tx: ReturnType<typeof makeTx>) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: typeof tx) => Promise<unknown>,
  ) => fn(tx)) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── submit ──────────────────────────────────────────────────────────────────

describe("submitAnnualPlan", () => {
  it("refuses a user without audit_plan:submit", async () => {
    as(USER_A, ["AUDITOR"]);
    const result = await submitAnnualPlan({ annualPlanId: PLAN });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("rejects a malformed id before opening a transaction", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const result = await submitAnnualPlan({ annualPlanId: "nope" });
    expect(result).toEqual({ success: false, error: "Invalid annual plan ID" });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("freezes the snapshot, moves DRAFT → SUBMITTED and notifies every other active CAE", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const tx = makeTx(plan(), {
      engagements: [
        engagement("e1"),
        engagement("e2", { auditType: "SURPRISE" }),
        engagement("e3", { status: "CANCELLED" }),
      ],
      caes: [{ id: USER_B }, { id: CAE_2 }],
    });
    runTx(tx);

    const result = await submitAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: true,
      data: {
        id: PLAN,
        status: "SUBMITTED",
        engagementCount: 1,
        notified: 2,
      },
    });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "annual_plan.submitted",
      expect.any(Function),
    );
    const update = tx.annualAuditPlan.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({
      id: PLAN,
      tenantId: TENANT_A,
      status: "DRAFT",
    });
    expect(update.data).toMatchObject({
      status: "SUBMITTED",
      submittedById: USER_A,
      returnReason: null,
      snapshot: {
        schemaVersion: 1,
        fiscalYear: 2026,
        version: 1,
        rows: [
          {
            engagementId: "e1",
            branchCode: "BR002",
            branchName: "Kothrud",
            quarter: "Q3_OCT_DEC",
            plannedStart: "2026-10-05",
            plannedEnd: null,
            ramScore: 3.5,
            auditFrequency: 12,
          },
        ],
      },
    });
    expect(tx.user.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_A,
        status: "ACTIVE",
        roles: { has: "CAE" },
        id: { not: USER_A },
      },
      select: { id: true },
    });
    expect(createInAppNotification).toHaveBeenCalledTimes(2);
    expect(createInAppNotification).toHaveBeenCalledWith(tx, {
      tenantId: TENANT_A,
      recipientId: USER_B,
      type: "annual_plan.submitted",
      title: "FY 2026-27 audit plan v1 submitted for approval",
      body: "Test User submitted 1 engagements.",
      href: "/audit-plans",
    });
  });

  it("locks the plan row before reading its status and its engagements", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const tx = makeTx(plan(), { engagements: [engagement("e1")] });
    runTx(tx);

    const result = await submitAnnualPlan({ annualPlanId: PLAN });

    expect(result.success).toBe(true);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql, ...params] = tx.$queryRaw.mock.calls[0];
    expect((sql as string[]).join("?")).toMatch(
      /FROM "AnnualAuditPlan"[\s\S]*"tenantId"[\s\S]*FOR UPDATE/,
    );
    expect(params).toEqual([PLAN, TENANT_A]);
    const lockAt = tx.$queryRaw.mock.invocationCallOrder[0];
    expect(lockAt).toBeLessThan(
      tx.annualAuditPlan.findFirst.mock.invocationCallOrder[0],
    );
    expect(lockAt).toBeLessThan(
      tx.auditEngagement.findMany.mock.invocationCallOrder[0],
    );
  });

  it("refuses a plan with no engagements and writes nothing", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const tx = makeTx(plan(), {
      engagements: [engagement("s", { auditType: "SURPRISE" })],
    });
    runTx(tx);

    const result = await submitAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: false,
      error: "The plan has no engagements to submit.",
    });
    expect(tx.annualAuditPlan.updateMany).not.toHaveBeenCalled();
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it("refuses a plan that is not DRAFT", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const tx = makeTx(plan({ status: "APPROVED" }), {
      engagements: [engagement("e1")],
    });
    runTx(tx);

    const result = await submitAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: false,
      error: "This plan is approved and cannot be submitted.",
    });
  });

  it("says the plan was not found for another tenant's id", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    runTx(makeTx(null));
    expect(await submitAnnualPlan({ annualPlanId: PLAN })).toEqual({
      success: false,
      error: "Annual plan not found.",
    });
  });

  it("refuses when a concurrent change moved the plan first", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    runTx(makeTx(plan(), { engagements: [engagement("e1")], updateCount: 0 }));
    expect(await submitAnnualPlan({ annualPlanId: PLAN })).toEqual({
      success: false,
      error: "The plan changed while you were working on it. Reload the page.",
    });
  });

  it("hides unexpected errors behind a generic message", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    vi.mocked(withAuditedMutation).mockRejectedValue(
      new Error("connection reset"),
    );
    expect(await submitAnnualPlan({ annualPlanId: PLAN })).toEqual({
      success: false,
      error: "Failed to submit the annual plan. Please try again.",
    });
  });
});

// ─── return ──────────────────────────────────────────────────────────────────

describe("returnAnnualPlan", () => {
  it("refuses an AUDIT_MANAGER", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const result = await returnAnnualPlan({ annualPlanId: PLAN, reason: "x" });
    expect(result.success).toBe(false);
  });

  it("requires a reason", async () => {
    as(USER_B, ["CAE"]);
    const result = await returnAnnualPlan({
      annualPlanId: PLAN,
      reason: "   ",
    });
    expect(result).toEqual({
      success: false,
      error: "Give a reason for returning the plan.",
    });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("moves SUBMITTED → DRAFT with the reason and notifies the submitter", async () => {
    as(USER_B, ["CAE"]);
    const tx = makeTx(plan({ status: "SUBMITTED", submittedById: USER_A }));
    runTx(tx);

    const result = await returnAnnualPlan({
      annualPlanId: PLAN,
      reason: "Q3 carries nine branches; spread them.",
    });

    expect(result).toEqual({
      success: true,
      data: { id: PLAN, status: "DRAFT" },
    });
    const update = tx.annualAuditPlan.updateMany.mock.calls[0][0];
    expect(update.where.status).toBe("SUBMITTED");
    expect(update.data).toMatchObject({
      status: "DRAFT",
      returnReason: "Q3 carries nine branches; spread them.",
    });
    expect(createInAppNotification).toHaveBeenCalledWith(tx, {
      tenantId: TENANT_A,
      recipientId: USER_A,
      type: "annual_plan.returned",
      title: "FY 2026-27 audit plan v1 returned",
      body: "Q3 carries nine branches; spread them.",
      href: "/audit-plans",
    });
  });
});

// ─── approve ─────────────────────────────────────────────────────────────────

describe("approveAnnualPlan", () => {
  it("refuses an AUDIT_MANAGER", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const result = await approveAnnualPlan({ annualPlanId: PLAN });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("approves when a different CAE checks and notifies the submitter", async () => {
    as(USER_B, ["CAE"]);
    const tx = makeTx(plan({ status: "SUBMITTED", submittedById: USER_A }));
    runTx(tx);

    const result = await approveAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: true,
      data: { id: PLAN, status: "APPROVED" },
    });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "annual_plan.approved",
      expect.any(Function),
    );
    expect(tx.annualAuditPlan.updateMany.mock.calls[0][0].data).toMatchObject({
      status: "APPROVED",
      approvedById: USER_B,
    });
    expect(createInAppNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientId: USER_A,
        type: "annual_plan.approved",
        title: "FY 2026-27 audit plan v1 approved",
      }),
    );
  });

  it("refuses the submitter (maker-checker) and writes nothing", async () => {
    as(USER_A, ["CAE", "AUDIT_MANAGER"]);
    const tx = makeTx(plan({ status: "SUBMITTED", submittedById: USER_A }));
    runTx(tx);

    const result = await approveAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: false,
      error: "You submitted this version. Another CAE must approve it.",
    });
    expect(tx.annualAuditPlan.updateMany).not.toHaveBeenCalled();
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it("refuses a DRAFT", async () => {
    as(USER_B, ["CAE"]);
    runTx(makeTx(plan()));
    const result = await approveAnnualPlan({ annualPlanId: PLAN });
    expect(result).toEqual({
      success: false,
      error: "This plan is a draft and cannot be approved.",
    });
  });
});

// ─── record ACB approval ─────────────────────────────────────────────────────

describe("recordBoardApproval", () => {
  const input = {
    annualPlanId: PLAN,
    resolutionRef: "ACB/2026/14",
    resolutionDate: "2026-04-20",
  };

  it("refuses an AUDIT_MANAGER", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    expect((await recordBoardApproval(input)).success).toBe(false);
  });

  it("requires the resolution reference and a date", async () => {
    as(USER_B, ["CAE"]);
    expect(await recordBoardApproval({ ...input, resolutionRef: " " })).toEqual(
      {
        success: false,
        error: "Enter the ACB resolution reference.",
      },
    );
    expect(
      await recordBoardApproval({ ...input, resolutionDate: "20/04/2026" }),
    ).toEqual({
      success: false,
      error: "Enter the date of the ACB resolution.",
    });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses a resolution date in the future", async () => {
    as(USER_B, ["CAE"]);
    expect(
      await recordBoardApproval({ ...input, resolutionDate: "2999-01-01" }),
    ).toEqual({
      success: false,
      error: "The ACB resolution date cannot be in the future.",
    });
  });

  it("moves APPROVED → BOARD_APPROVED with ref and date and notifies the submitter", async () => {
    as(USER_B, ["CAE"]);
    const tx = makeTx(plan({ status: "APPROVED", submittedById: USER_A }));
    runTx(tx);

    const result = await recordBoardApproval(input);

    expect(result).toEqual({
      success: true,
      data: { id: PLAN, status: "BOARD_APPROVED" },
    });
    expect(tx.annualAuditPlan.updateMany.mock.calls[0][0]).toEqual({
      where: { id: PLAN, tenantId: TENANT_A, status: "APPROVED" },
      data: {
        status: "BOARD_APPROVED",
        boardResolutionRef: "ACB/2026/14",
        boardApprovedAt: new Date("2026-04-20T00:00:00.000Z"),
        boardRecordedById: USER_B,
      },
    });
    expect(createInAppNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientId: USER_A,
        type: "annual_plan.board_approved",
      }),
    );
  });

  it("does not notify the CAE who is also the submitter", async () => {
    as(USER_A, ["CAE"]);
    runTx(makeTx(plan({ status: "APPROVED", submittedById: USER_A })));
    const result = await recordBoardApproval(input);
    expect(result.success).toBe(true);
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it("refuses a SUBMITTED plan", async () => {
    as(USER_B, ["CAE"]);
    runTx(makeTx(plan({ status: "SUBMITTED", submittedById: USER_A })));
    const result = await recordBoardApproval(input);
    expect(result.success).toBe(false);
  });
});

// ─── revise ──────────────────────────────────────────────────────────────────

describe("reviseAnnualPlan", () => {
  it("refuses an AUDITOR", async () => {
    as(USER_A, ["AUDITOR"]);
    expect((await reviseAnnualPlan({ annualPlanId: PLAN })).success).toBe(
      false,
    );
  });

  it("supersedes the approved version, creates v n+1 DRAFT and repoints quarter rows", async () => {
    as(USER_A, ["AUDIT_MANAGER"]);
    const tx = makeTx(
      plan({ status: "BOARD_APPROVED", submittedById: USER_A }),
    );
    runTx(tx);

    const result = await reviseAnnualPlan({ annualPlanId: PLAN });

    expect(result).toEqual({
      success: true,
      data: {
        id: NEXT_PLAN,
        version: 2,
        supersededId: PLAN,
        quarterRows: 4,
      },
    });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "annual_plan.revised",
      expect.any(Function),
    );
    expect(tx.annualAuditPlan.updateMany).toHaveBeenCalledWith({
      where: { id: PLAN, tenantId: TENANT_A, status: "BOARD_APPROVED" },
      data: { status: "SUPERSEDED" },
    });
    expect(tx.annualAuditPlan.create).toHaveBeenCalledWith({
      data: {
        tenantId: TENANT_A,
        fiscalYear: 2026,
        version: 2,
        status: "DRAFT",
        supersedesId: PLAN,
        createdById: USER_A,
      },
      select: { id: true, version: true },
    });
    expect(tx.auditPlan.updateMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_A, annualPlanId: PLAN },
      data: { annualPlanId: NEXT_PLAN },
    });
  });

  it("refuses to revise a DRAFT or SUBMITTED version", async () => {
    as(USER_A, ["CAE"]);
    for (const status of ["DRAFT", "SUBMITTED"]) {
      const tx = makeTx(plan({ status }));
      runTx(tx);
      const result = await reviseAnnualPlan({ annualPlanId: PLAN });
      expect(result.success).toBe(false);
      expect(tx.annualAuditPlan.create).not.toHaveBeenCalled();
    }
  });
});

// ─── row lock ────────────────────────────────────────────────────────────────

describe("every status move locks the plan row before reading it", () => {
  const moves: [string, string, () => Promise<{ success: boolean }>][] = [
    [
      "return",
      "SUBMITTED",
      () => returnAnnualPlan({ annualPlanId: PLAN, reason: "Spread Q3." }),
    ],
    ["approve", "SUBMITTED", () => approveAnnualPlan({ annualPlanId: PLAN })],
    [
      "record board approval",
      "APPROVED",
      () =>
        recordBoardApproval({
          annualPlanId: PLAN,
          resolutionRef: "ACB/2026/14",
          resolutionDate: "2026-04-20",
        }),
    ],
    ["revise", "APPROVED", () => reviseAnnualPlan({ annualPlanId: PLAN })],
  ];

  for (const [name, status, run] of moves) {
    it(name, async () => {
      as(USER_B, ["CAE"]);
      const tx = makeTx(plan({ status, submittedById: USER_A }));
      runTx(tx);

      expect((await run()).success).toBe(true);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([PLAN, TENANT_A]);
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.annualAuditPlan.findFirst.mock.invocationCallOrder[0],
      );
    });
  }
});
