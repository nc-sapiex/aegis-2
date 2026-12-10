import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn(() => ({ kind: "user" })),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prismaForTenant: vi.fn() }));

import { createQaCycle } from "../create-cycle";
import { rateQaCriterion } from "../rate-criterion";
import { completeQaCycle } from "../complete-cycle";
import { createQaImprovementAction } from "../create-action";
import { updateQaActionStatus } from "../update-action-status";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { prismaForTenant } from "@/lib/prisma";
import { flattenFramework } from "@/lib/qa-framework";
import { fakeSession, TENANT_A, USER_A, USER_B } from "@/test/factories";

const CYCLE = "51515151-5151-4151-8151-515151515151";
const ROW = "61616161-6161-4161-8161-616161616161";
const ACTION = "71717171-7171-4171-8171-717171717171";

const db = {
  qaAssessmentCycle: { findFirst: vi.fn() },
  qaSelfAssessment: { findFirst: vi.fn() },
  qaImprovementAction: { findFirst: vi.fn() },
};
const tx = {
  // The FOR UPDATE row lock on the cycle.
  $queryRaw: vi.fn(),
  qaAssessmentCycle: {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
  qaSelfAssessment: {
    createMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
  qaImprovementAction: { create: vi.fn(), update: vi.fn() },
  user: { findFirst: vi.fn() },
};

/** The lock SQL ran on the cycle, with (cycleId, tenantId) bound. */
function expectCycleLocked() {
  expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  const [sql, ...params] = tx.$queryRaw.mock.calls[0];
  expect((sql as string[]).join("?")).toMatch(
    /FROM "QaAssessmentCycle"[\s\S]*"tenantId"[\s\S]*FOR UPDATE/,
  );
  expect(params).toEqual([CYCLE, TENANT_A]);
}

function asRole(roles: string[], userId = USER_A) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles: roles as never, userId }) as never,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  asRole(["CAE"]);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(prismaForTenant).mockReturnValue(db as never);
  tx.$queryRaw.mockResolvedValue([{ id: CYCLE }]);
  tx.qaSelfAssessment.updateMany.mockResolvedValue({ count: 1 });
  tx.qaAssessmentCycle.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: unknown) => unknown,
  ) => fn(tx)) as never);
});

describe("createQaCycle", () => {
  it("refuses a role without qa_assessment:manage", async () => {
    asRole(["AUDITOR"]);
    const r = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(r.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses when the quality module is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const r = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(r).toEqual({
      success: false,
      error: "Quality management is not enabled.",
    });
    expect(isFeatureEnabled).toHaveBeenCalledWith(TENANT_A, "quality");
  });

  it("requires an assessor for an external review", async () => {
    const r = await createQaCycle({
      kind: "EXTERNAL_PERIODIC",
      fiscalYear: 2025,
    });
    expect(r.success).toBe(false);
  });

  it("refuses a duplicate cycle for the same kind and year", async () => {
    db.qaAssessmentCycle.findFirst.mockResolvedValue({ id: CYCLE });
    const r = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(r.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("snapshots every framework criterion under an audited mutation", async () => {
    db.qaAssessmentCycle.findFirst.mockResolvedValue(null);
    tx.qaAssessmentCycle.create.mockResolvedValue({ id: CYCLE });
    const r = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(r).toEqual({ success: true, data: { id: CYCLE } });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "quality.cycle_created",
      expect.any(Function),
    );
    expect(tx.qaAssessmentCycle.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      title: "Annual internal self-assessment FY 2025-26",
    });
    const rows = tx.qaSelfAssessment.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(flattenFramework().length);
    expect(rows[0]).toMatchObject({
      tenantId: TENANT_A,
      cycleId: CYCLE,
      assessmentYear: 2025,
    });
  });
});

describe("rateQaCriterion", () => {
  it("rejects a gap rating without remarks before touching the database", async () => {
    const r = await rateQaCriterion({
      assessmentId: ROW,
      rating: "DOES_NOT_CONFORM",
      evidence: "Charter",
    });
    expect(r.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses to rate in a completed cycle, checked under the cycle lock", async () => {
    tx.qaSelfAssessment.findFirst.mockResolvedValue({
      id: ROW,
      cycleId: CYCLE,
    });
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({ status: "COMPLETED" });
    const r = await rateQaCriterion({
      assessmentId: ROW,
      rating: "CONFORMS",
      evidence: "Charter",
    });
    expect(r).toEqual({
      success: false,
      error: "This cycle is completed; its ratings are frozen.",
    });
    expectCycleLocked();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.qaAssessmentCycle.findFirst.mock.invocationCallOrder[0],
    );
    expect(tx.qaSelfAssessment.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a criterion that is not this tenant's", async () => {
    tx.qaSelfAssessment.findFirst.mockResolvedValue(null);
    const r = await rateQaCriterion({
      assessmentId: ROW,
      rating: "CONFORMS",
      evidence: "Charter",
    });
    expect(r).toEqual({ success: false, error: "Criterion not found." });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it("stores the rating only while the cycle is still IN_PROGRESS", async () => {
    tx.qaSelfAssessment.findFirst.mockResolvedValue({
      id: ROW,
      cycleId: CYCLE,
    });
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({ status: "IN_PROGRESS" });
    const r = await rateQaCriterion({
      assessmentId: ROW,
      rating: "PARTIALLY_CONFORMS",
      evidence: "ACB minutes",
      remarks: "Plan not revised mid-year",
    });
    expect(r).toEqual({
      success: true,
      data: { id: ROW, gapIdentified: true },
    });
    expectCycleLocked();
    expect(tx.qaSelfAssessment.updateMany).toHaveBeenCalledWith({
      where: {
        id: ROW,
        tenantId: TENANT_A,
        cycle: { tenantId: TENANT_A, status: "IN_PROGRESS" },
      },
      data: expect.objectContaining({
        response: "PARTIALLY_CONFORMS",
        gapIdentified: true,
        ratedById: USER_A,
      }),
    });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.qaSelfAssessment.updateMany.mock.invocationCallOrder[0],
    );
  });

  it("refuses when the conditional update finds the cycle closed", async () => {
    tx.qaSelfAssessment.findFirst.mockResolvedValue({
      id: ROW,
      cycleId: CYCLE,
    });
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({ status: "IN_PROGRESS" });
    tx.qaSelfAssessment.updateMany.mockResolvedValue({ count: 0 });
    const r = await rateQaCriterion({
      assessmentId: ROW,
      rating: "CONFORMS",
      evidence: "Charter",
    });
    expect(r).toEqual({
      success: false,
      error: "This cycle is completed; its ratings are frozen.",
    });
  });
});

describe("completeQaCycle", () => {
  it("refuses while criteria are unrated", async () => {
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({
      status: "IN_PROGRESS",
      assessments: [
        { iiaStandard: "A", response: "CONFORMS" },
        { iiaStandard: "A", response: null },
      ],
    });
    const r = await completeQaCycle({ cycleId: CYCLE });
    expect(r).toEqual({
      success: false,
      error: "1 criteria are not yet rated.",
    });
    expect(tx.qaAssessmentCycle.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a completed cycle, checked under the lock", async () => {
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({
      status: "COMPLETED",
      assessments: [{ iiaStandard: "A", response: "CONFORMS" }],
    });
    const r = await completeQaCycle({ cycleId: CYCLE });
    expect(r).toEqual({
      success: false,
      error: "This cycle is already completed.",
    });
    expectCycleLocked();
    expect(tx.qaAssessmentCycle.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a cycle that is not this tenant's", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    const r = await completeQaCycle({ cycleId: CYCLE });
    expect(r).toEqual({ success: false, error: "Cycle not found." });
    expect(tx.qaAssessmentCycle.findFirst).not.toHaveBeenCalled();
  });

  it("locks, reads the criteria in the same transaction, then records the overall rating", async () => {
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({
      status: "IN_PROGRESS",
      assessments: [
        { iiaStandard: "A", response: "CONFORMS" },
        { iiaStandard: "A", response: "CONFORMS" },
      ],
    });
    const r = await completeQaCycle({ cycleId: CYCLE });
    expect(r).toEqual({ success: true, data: { overallRating: "CONFORMS" } });
    expectCycleLocked();
    expect(db.qaAssessmentCycle.findFirst).not.toHaveBeenCalled();
    const lockAt = tx.$queryRaw.mock.invocationCallOrder[0];
    const readAt = tx.qaAssessmentCycle.findFirst.mock.invocationCallOrder[0];
    expect(lockAt).toBeLessThan(readAt);
    expect(readAt).toBeLessThan(
      tx.qaAssessmentCycle.updateMany.mock.invocationCallOrder[0],
    );
    const update = tx.qaAssessmentCycle.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({
      id: CYCLE,
      tenantId: TENANT_A,
      status: "IN_PROGRESS",
    });
    expect(update.data).toMatchObject({
      status: "COMPLETED",
      overallRating: "CONFORMS",
      completedById: USER_A,
    });
  });

  it("refuses when the conditional update finds the cycle already completed", async () => {
    tx.qaAssessmentCycle.findFirst.mockResolvedValue({
      status: "IN_PROGRESS",
      assessments: [{ iiaStandard: "A", response: "CONFORMS" }],
    });
    tx.qaAssessmentCycle.updateMany.mockResolvedValue({ count: 0 });
    const r = await completeQaCycle({ cycleId: CYCLE });
    expect(r).toEqual({
      success: false,
      error: "This cycle is already completed.",
    });
  });
});

describe("createQaImprovementAction", () => {
  const input = {
    assessmentId: ROW,
    title: "Commission an external quality assessment",
    ownerId: USER_B,
    targetDate: "2026-03-31",
  };

  it("refuses an action on a criterion that is not a gap", async () => {
    db.qaSelfAssessment.findFirst.mockResolvedValue({
      cycleId: CYCLE,
      criterionCode: "IIA-III.4",
      response: "CONFORMS",
    });
    const r = await createQaImprovementAction(input);
    expect(r.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("rejects an owner from another tenant", async () => {
    db.qaSelfAssessment.findFirst.mockResolvedValue({
      cycleId: CYCLE,
      criterionCode: "IIA-III.4",
      response: "DOES_NOT_CONFORM",
    });
    tx.user.findFirst.mockResolvedValue(null);
    const r = await createQaImprovementAction(input);
    expect(r).toEqual({
      success: false,
      error: "Choose an active owner who can open Quality management.",
    });
    expect(tx.user.findFirst).toHaveBeenCalledWith({
      where: { id: USER_B, tenantId: TENANT_A, status: "ACTIVE" },
      select: { roles: true },
    });
    expect(tx.qaImprovementAction.create).not.toHaveBeenCalled();
  });

  it("rejects an owner who cannot open Quality management", async () => {
    db.qaSelfAssessment.findFirst.mockResolvedValue({
      cycleId: CYCLE,
      criterionCode: "IIA-III.4",
      response: "DOES_NOT_CONFORM",
    });
    tx.user.findFirst.mockResolvedValue({ roles: ["BRANCH_HEAD"] });
    const r = await createQaImprovementAction(input);
    expect(r.success).toBe(false);
    expect(tx.qaImprovementAction.create).not.toHaveBeenCalled();
  });

  it("creates the action and notifies the owner in the same transaction", async () => {
    db.qaSelfAssessment.findFirst.mockResolvedValue({
      cycleId: CYCLE,
      criterionCode: "IIA-III.4",
      response: "DOES_NOT_CONFORM",
    });
    tx.user.findFirst.mockResolvedValue({ roles: ["AUDIT_MANAGER"] });
    tx.qaImprovementAction.create.mockResolvedValue({ id: ACTION });
    const r = await createQaImprovementAction(input);
    expect(r).toEqual({ success: true, data: { id: ACTION } });
    expect(tx.qaImprovementAction.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      cycleId: CYCLE,
      ownerId: USER_B,
      targetDate: new Date("2026-03-31T00:00:00Z"),
    });
    expect(createInAppNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ recipientId: USER_B, tenantId: TENANT_A }),
    );
  });
});

describe("updateQaActionStatus", () => {
  it("lets an owner with read access update their own action", async () => {
    asRole(["AUDIT_MANAGER"], USER_B);
    db.qaImprovementAction.findFirst.mockResolvedValue({
      status: "OPEN",
      ownerId: USER_B,
      cycleId: CYCLE,
    });
    const r = await updateQaActionStatus({
      actionId: ACTION,
      status: "IN_PROGRESS",
    });
    expect(r).toEqual({ success: true });
  });

  it("refuses a read-only user who does not own the action", async () => {
    asRole(["AUDIT_MANAGER"], USER_B);
    db.qaImprovementAction.findFirst.mockResolvedValue({
      status: "OPEN",
      ownerId: USER_A,
      cycleId: CYCLE,
    });
    const r = await updateQaActionStatus({
      actionId: ACTION,
      status: "IN_PROGRESS",
    });
    expect(r.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("requires a closure note to complete and rejects illegal moves", async () => {
    db.qaImprovementAction.findFirst.mockResolvedValue({
      status: "OPEN",
      ownerId: USER_A,
      cycleId: CYCLE,
    });
    expect(
      (await updateQaActionStatus({ actionId: ACTION, status: "COMPLETED" }))
        .success,
    ).toBe(false);

    db.qaImprovementAction.findFirst.mockResolvedValue({
      status: "CANCELLED",
      ownerId: USER_A,
      cycleId: CYCLE,
    });
    expect(
      (
        await updateQaActionStatus({
          actionId: ACTION,
          status: "COMPLETED",
          closureNote: "Done",
        })
      ).success,
    ).toBe(false);
  });
});
