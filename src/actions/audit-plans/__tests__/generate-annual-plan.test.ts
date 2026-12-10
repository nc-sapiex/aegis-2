import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/audit-plans", () => ({
  getBranchesForAnnualPlan: vi.fn(),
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

import { generateAnnualPlan } from "../generate-annual-plan";
import { getRequiredSession } from "@/data-access/session";
import { getBranchesForAnnualPlan } from "@/data-access/audit-plans";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import {
  BRANCH_A,
  BRANCH_B,
  TENANT_A,
  USER_A,
  fakeSession,
} from "@/test/factories";

const ANNUAL_PLAN = "71717171-7171-4171-8171-717171717171";

const schedules = [
  {
    branchId: BRANCH_A,
    branchCode: "BR001",
    branchName: "Main",
    ramScore: 4,
    lastAuditDate: null,
    nextAuditDate: new Date("2027-01-15T00:00:00Z"),
    priority: "HIGH",
    quarterAssigned: "Q4_JAN_MAR",
    auditFrequency: 12,
  },
  {
    branchId: BRANCH_B,
    branchCode: "BR002",
    branchName: "Kothrud",
    ramScore: 2,
    lastAuditDate: null,
    nextAuditDate: new Date("2026-08-01T00:00:00Z"),
    priority: "LOW",
    quarterAssigned: "Q2_JUL_SEP",
    auditFrequency: 24,
  },
];

type Current = { id: string; version: number; status: string } | null;

function makeTx(opts: {
  current: Current;
  /** What the re-read under the row lock sees; defaults to `current`. */
  afterLock?: Current;
  existingRows?: { quarter: string; id: string; annualPlanId: string | null }[];
  started?: { branchId: string }[];
}) {
  return {
    $queryRaw: vi
      .fn()
      .mockResolvedValue(opts.current ? [{ id: opts.current.id }] : []),
    annualAuditPlan: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce(opts.current)
        .mockResolvedValue(
          opts.afterLock === undefined ? opts.current : opts.afterLock,
        ),
      create: vi
        .fn()
        .mockResolvedValue({ id: ANNUAL_PLAN, version: 1, status: "DRAFT" }),
    },
    auditPlan: {
      findFirst: vi.fn(
        async ({ where }: { where: { quarter: string } }) =>
          opts.existingRows?.find((r) => r.quarter === where.quarter) ?? null,
      ),
      update: vi.fn(),
      create: vi.fn(async ({ data }: { data: { quarter: string } }) => ({
        id: `row-${data.quarter}`,
      })),
    },
    auditEngagement: {
      deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
      findMany: vi.fn().mockResolvedValue(opts.started ?? []),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({
        count: data.length,
      })),
    },
  };
}

function runTx(tx: ReturnType<typeof makeTx>) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: typeof tx) => Promise<unknown>,
  ) => fn(tx)) as never);
}

describe("generateAnnualPlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ userId: USER_A, roles: ["AUDIT_MANAGER"] }) as never,
    );
    vi.mocked(getBranchesForAnnualPlan).mockResolvedValue(schedules as never);
  });

  it("refuses a user without audit_plan:create", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["AUDITOR"] }) as never,
    );
    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("previews without writing", async () => {
    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: false,
    });
    expect(result).toEqual({ success: true, data: { preview: schedules } });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("first commit creates a DRAFT v1, four linked quarter rows and files engagements by quarter", async () => {
    const tx = makeTx({ current: null });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "audit_plan.generated",
      expect.any(Function),
    );
    expect(tx.annualAuditPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          tenantId: TENANT_A,
          fiscalYear: 2026,
          version: 1,
          status: "DRAFT",
          createdById: USER_A,
        },
      }),
    );
    expect(tx.auditPlan.create).toHaveBeenCalledTimes(4);
    for (const call of tx.auditPlan.create.mock.calls) {
      expect(call[0].data).toMatchObject({
        tenantId: TENANT_A,
        year: 2026,
        annualPlanId: ANNUAL_PLAN,
      });
    }
    const created = tx.auditEngagement.createMany.mock.calls[0][0].data as {
      branchId: string;
      auditPlanId: string;
      metadata: unknown;
    }[];
    expect(created).toEqual([
      expect.objectContaining({
        branchId: BRANCH_A,
        auditPlanId: "row-Q4_JAN_MAR",
        metadata: { source: "annual_plan_generator" },
      }),
      expect.objectContaining({
        branchId: BRANCH_B,
        auditPlanId: "row-Q2_JUL_SEP",
      }),
    ]);
    expect(result).toEqual({
      success: true,
      data: {
        planId: ANNUAL_PLAN,
        version: 1,
        engagementsCount: 2,
        replacedCount: 3,
        skippedCount: 0,
      },
    });
  });

  it("a repeat commit on a DRAFT reuses it, links existing rows and deletes only generated PLANNED engagements", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 2, status: "DRAFT" },
      existingRows: [
        { quarter: "Q1_APR_JUN", id: "seed-q1", annualPlanId: null },
        { quarter: "Q2_JUL_SEP", id: "q2", annualPlanId: ANNUAL_PLAN },
      ],
    });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(tx.annualAuditPlan.create).not.toHaveBeenCalled();
    expect(tx.auditPlan.update).toHaveBeenCalledTimes(1);
    expect(tx.auditPlan.update).toHaveBeenCalledWith({
      where: { id: "seed-q1" },
      data: { annualPlanId: ANNUAL_PLAN },
    });
    expect(tx.auditPlan.create).toHaveBeenCalledTimes(2);
    expect(tx.auditEngagement.deleteMany).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_A,
        auditPlanId: {
          in: ["seed-q1", "q2", "row-Q3_OCT_DEC", "row-Q4_JAN_MAR"],
        },
        metadata: { path: ["source"], equals: "annual_plan_generator" },
        status: "PLANNED",
      },
    });
    expect(
      result.success && "version" in result.data && result.data.version,
    ).toBe(2);
  });

  it("skips branches whose generated engagement has moved past PLANNED", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 2, status: "DRAFT" },
      started: [{ branchId: BRANCH_A }],
    });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    const created = tx.auditEngagement.createMany.mock.calls[0][0].data as {
      branchId: string;
    }[];
    expect(created.map((c) => c.branchId)).toEqual([BRANCH_B]);
    expect(result).toMatchObject({
      success: true,
      data: { engagementsCount: 1, skippedCount: 1 },
    });
  });

  it("refuses to regenerate a submitted plan", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 1, status: "SUBMITTED" },
    });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(result).toEqual({
      success: false,
      error:
        "The FY 2026-27 plan (v1) is submitted for approval. It can be regenerated after it is returned.",
    });
    expect(tx.auditEngagement.createMany).not.toHaveBeenCalled();
  });

  it.each(["APPROVED", "BOARD_APPROVED"])(
    "refuses to regenerate a %s plan: revise first",
    async (status) => {
      const tx = makeTx({
        current: { id: ANNUAL_PLAN, version: 3, status },
      });
      runTx(tx);

      const result = await generateAnnualPlan({
        fiscalYear: "2026-27",
        autoCreateEngagements: true,
      });

      expect(result).toEqual({
        success: false,
        error: "The FY 2026-27 plan (v3) is approved. Revise the plan first.",
      });
      expect(tx.auditPlan.create).not.toHaveBeenCalled();
    },
  );

  it("locks an existing version FOR UPDATE and re-reads it before deciding", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 2, status: "DRAFT" },
    });
    runTx(tx);

    await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql, ...params] = tx.$queryRaw.mock.calls[0];
    expect((sql as string[]).join("?")).toMatch(
      /FROM "AnnualAuditPlan"[\s\S]*"tenantId"[\s\S]*FOR UPDATE/,
    );
    expect(params).toEqual([ANNUAL_PLAN, TENANT_A]);
    const [first, second] =
      tx.annualAuditPlan.findFirst.mock.invocationCallOrder;
    const lockAt = tx.$queryRaw.mock.invocationCallOrder[0];
    expect(first).toBeLessThan(lockAt);
    expect(lockAt).toBeLessThan(second);
    expect(lockAt).toBeLessThan(
      tx.auditEngagement.deleteMany.mock.invocationCallOrder[0],
    );
  });

  it("refuses when a submit committed while it waited for the lock", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 1, status: "DRAFT" },
      afterLock: { id: ANNUAL_PLAN, version: 1, status: "SUBMITTED" },
    });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(result).toEqual({
      success: false,
      error:
        "The FY 2026-27 plan (v1) is submitted for approval. It can be regenerated after it is returned.",
    });
    expect(tx.auditPlan.create).not.toHaveBeenCalled();
    expect(tx.auditEngagement.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses when a revise made a newer version current while it waited", async () => {
    const tx = makeTx({
      current: { id: ANNUAL_PLAN, version: 1, status: "DRAFT" },
      afterLock: { id: "newer-version", version: 2, status: "DRAFT" },
    });
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(result).toEqual({
      success: false,
      error: "The plan changed while you were working on it. Reload the page.",
    });
    expect(tx.auditEngagement.deleteMany).not.toHaveBeenCalled();
  });

  it("a first commit takes no lock and loses a v1 race with a clean refusal", async () => {
    const tx = makeTx({ current: null });
    tx.annualAuditPlan.create.mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );
    runTx(tx);

    const result = await generateAnnualPlan({
      fiscalYear: "2026-27",
      autoCreateEngagements: true,
    });

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: false,
      error: "The plan changed while you were working on it. Reload the page.",
    });
  });
});
