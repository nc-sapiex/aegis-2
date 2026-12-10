import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenantClient } from "@/lib/tenant-client";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  addTeamMember,
  integrationOwner,
  withFixtures,
  type AuthSessionLike,
} from "../../../../tests/integration/harness";

/**
 * Annual plan approval end to end on a real database (core-cycle gaps §1):
 * generate → submit → approve (refused for the submitter) → ACB approval →
 * revise; the engagement gate blocks, then unblocks, then blocks again under
 * the revised draft; AnnualAuditPlan rows stay inside their tenant.
 *
 * Runs only in CI (CLAUDE.md: the harness resets its database).
 */

const FY = "2026-27";

let tenantA: string;
let tenantB: string;
let maker: AuthSessionLike; // CAE + AUDIT_MANAGER: generates and submits
let checker: AuthSessionLike; // CAE: approves
let outsider: AuthSessionLike; // CAE of tenant B

async function as<T>(
  session: AuthSessionLike,
  load: () => Promise<T>,
): Promise<T> {
  vi.resetModules();
  mockSessionModule(session);
  return load();
}

const actions = () => ({
  generate: import("../generate-annual-plan").then((m) => m.generateAnnualPlan),
  submit: import("../submit-annual-plan").then((m) => m.submitAnnualPlan),
  approve: import("../approve-annual-plan").then((m) => m.approveAnnualPlan),
  board: import("../record-board-approval").then((m) => m.recordBoardApproval),
  revise: import("../revise-annual-plan").then((m) => m.reviseAnnualPlan),
  transition: import("../../audit-execution/transition-engagement-status").then(
    (m) => m.transitionEngagementStatus,
  ),
});

async function generatedEngagements() {
  return integrationOwner.auditEngagement.findMany({
    where: { tenantId: tenantA, auditPlan: { year: 2026 } },
    select: { id: true, branchId: true, status: true, metadata: true },
    orderBy: { createdAt: "asc" },
  });
}

beforeAll(async () => {
  await resetDatabase();
  tenantA = (await createTenant("Tenant A")).id;
  tenantB = (await createTenant("Tenant B")).id;
  const makerUser = await createUser(tenantA, ["CAE", "AUDIT_MANAGER"]);
  const checkerUser = await createUser(tenantA, ["CAE"]);
  const outsiderUser = await createUser(tenantB, ["CAE", "AUDIT_MANAGER"]);
  maker = fakeSession({
    id: makerUser.id,
    tenantId: tenantA,
    roles: ["CAE", "AUDIT_MANAGER"],
  });
  checker = fakeSession({
    id: checkerUser.id,
    tenantId: tenantA,
    roles: ["CAE"],
  });
  outsider = fakeSession({
    id: outsiderUser.id,
    tenantId: tenantB,
    roles: ["CAE", "AUDIT_MANAGER"],
  });

  await withFixtures(async () => {
    for (const [tenantId, code] of [
      [tenantA, "A001"],
      [tenantA, "A002"],
      [tenantB, "B001"],
    ] as const) {
      await integrationOwner.branch.create({
        data: {
          tenantId,
          code,
          name: `Branch ${code}`,
          city: "Pune",
          state: "Maharashtra",
          ramScore: 3.2,
          auditFrequency: 12,
        },
      });
    }
  });
});

afterAll(async () => {
  await integrationOwner.$disconnect();
});

describe("annual plan approval", () => {
  let planId: string;
  let gatedEngagementId: string;

  it("commit creates a DRAFT v1 with four linked quarter rows", async () => {
    const result = await as(maker, async () =>
      (await actions().generate)({
        fiscalYear: FY,
        autoCreateEngagements: true,
      }),
    );
    expect(result.success).toBe(true);
    if (!result.success || !("planId" in result.data)) throw new Error();
    planId = result.data.planId;
    expect(result.data.engagementsCount).toBe(2);

    const plan = await integrationOwner.annualAuditPlan.findUniqueOrThrow({
      where: { id: planId },
    });
    expect(plan).toMatchObject({
      tenantId: tenantA,
      fiscalYear: 2026,
      version: 1,
      status: "DRAFT",
      createdById: maker.user.id,
    });
    const rows = await integrationOwner.auditPlan.findMany({
      where: { tenantId: tenantA, year: 2026 },
    });
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.annualPlanId === planId)).toBe(true);

    const audit = await integrationOwner.auditLog.findMany({
      where: { tableName: "AnnualAuditPlan", recordId: planId },
    });
    expect(audit.map((a) => a.actionType)).toContain("audit_plan.generated");
  });

  it("a repeat commit replaces the draft's engagements instead of duplicating them", async () => {
    const result = await as(maker, async () =>
      (await actions().generate)({
        fiscalYear: FY,
        autoCreateEngagements: true,
      }),
    );
    expect(result).toMatchObject({
      success: true,
      data: { planId, engagementsCount: 2, replacedCount: 2 },
    });
    const engagements = await generatedEngagements();
    expect(engagements).toHaveLength(2);
    gatedEngagementId = engagements[0].id;
    await addTeamMember(tenantA, gatedEngagementId, checker.user.id);
  });

  it("the gate holds a planned engagement while the plan is a draft", async () => {
    const result = await as(checker, async () =>
      (await actions().transition)({
        engagementId: gatedEngagementId,
        targetStatus: "TEAM_ASSIGNED",
      }),
    );
    expect(result).toEqual({
      success: false,
      error: "The annual audit plan for FY 2026-27 is not approved yet.",
    });
  });

  it("submit freezes the snapshot and notifies the other CAE in-app", async () => {
    const result = await as(maker, async () =>
      (await actions().submit)({ annualPlanId: planId }),
    );
    expect(result).toMatchObject({
      success: true,
      data: { status: "SUBMITTED", engagementCount: 2, notified: 1 },
    });

    const plan = await integrationOwner.annualAuditPlan.findUniqueOrThrow({
      where: { id: planId },
    });
    expect(plan.status).toBe("SUBMITTED");
    expect(plan.submittedById).toBe(maker.user.id);
    expect(
      (plan.snapshot as { rows: { branchCode: string }[] }).rows
        .map((r) => r.branchCode)
        .sort(),
    ).toEqual(["A001", "A002"]);

    const notifications = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: tenantA, type: "annual_plan.submitted" },
    });
    expect(notifications.map((n) => n.recipientId)).toEqual([checker.user.id]);

    const audit = await integrationOwner.auditLog.findMany({
      where: {
        tableName: "AnnualAuditPlan",
        recordId: planId,
        actionType: "annual_plan.submitted",
      },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].userId).toBe(maker.user.id);
  });

  it("refuses a commit once the plan is submitted", async () => {
    const result = await as(maker, async () =>
      (await actions().generate)({
        fiscalYear: FY,
        autoCreateEngagements: true,
      }),
    );
    expect(result.success).toBe(false);
    expect(await generatedEngagements()).toHaveLength(2);
  });

  it("refuses approval by the submitter (maker-checker)", async () => {
    const result = await as(maker, async () =>
      (await actions().approve)({ annualPlanId: planId }),
    );
    expect(result).toEqual({
      success: false,
      error: "You submitted this version. Another CAE must approve it.",
    });
    const plan = await integrationOwner.annualAuditPlan.findUniqueOrThrow({
      where: { id: planId },
    });
    expect(plan.status).toBe("SUBMITTED");
  });

  it("another CAE approves; the submitter is notified; the gate opens", async () => {
    const result = await as(checker, async () =>
      (await actions().approve)({ annualPlanId: planId }),
    );
    expect(result).toEqual({
      success: true,
      data: { id: planId, status: "APPROVED" },
    });
    expect(
      await integrationOwner.inAppNotification.count({
        where: {
          recipientId: maker.user.id,
          type: "annual_plan.approved",
        },
      }),
    ).toBe(1);

    const moved = await as(checker, async () =>
      (await actions().transition)({
        engagementId: gatedEngagementId,
        targetStatus: "TEAM_ASSIGNED",
      }),
    );
    expect(moved).toEqual({
      success: true,
      data: { id: gatedEngagementId, status: "TEAM_ASSIGNED" },
    });
  });

  it("records the ACB resolution", async () => {
    const result = await as(checker, async () =>
      (await actions().board)({
        annualPlanId: planId,
        resolutionRef: "ACB/2026/14",
        resolutionDate: "2026-04-20",
      }),
    );
    expect(result.success).toBe(true);
    const plan = await integrationOwner.annualAuditPlan.findUniqueOrThrow({
      where: { id: planId },
    });
    expect(plan).toMatchObject({
      status: "BOARD_APPROVED",
      boardResolutionRef: "ACB/2026/14",
      boardRecordedById: checker.user.id,
    });
    expect(plan.boardApprovedAt?.toISOString().slice(0, 10)).toBe("2026-04-20");
  });

  it("revise creates v2 DRAFT, repoints the quarter rows and closes the gate for planned engagements", async () => {
    const result = await as(maker, async () =>
      (await actions().revise)({ annualPlanId: planId }),
    );
    expect(result.success).toBe(true);
    if (!result.success) throw new Error();
    const v2 = result.data.id;

    const [old, next] = await Promise.all([
      integrationOwner.annualAuditPlan.findUniqueOrThrow({
        where: { id: planId },
      }),
      integrationOwner.annualAuditPlan.findUniqueOrThrow({ where: { id: v2 } }),
    ]);
    expect(old.status).toBe("SUPERSEDED");
    expect(old.snapshot).not.toBeNull();
    expect(next).toMatchObject({
      version: 2,
      status: "DRAFT",
      supersedesId: planId,
    });
    const rows = await integrationOwner.auditPlan.findMany({
      where: { tenantId: tenantA, year: 2026 },
    });
    expect(rows.every((r) => r.annualPlanId === v2)).toBe(true);

    // The engagement already past PLANNED is untouched; the other waits.
    const engagements = await generatedEngagements();
    const started = engagements.find((e) => e.id === gatedEngagementId)!;
    const planned = engagements.find((e) => e.id !== gatedEngagementId)!;
    expect(started.status).toBe("TEAM_ASSIGNED");
    await addTeamMember(tenantA, planned.id, checker.user.id);
    const held = await as(checker, async () =>
      (await actions().transition)({
        engagementId: planned.id,
        targetStatus: "TEAM_ASSIGNED",
      }),
    );
    expect(held).toEqual({
      success: false,
      error: "The annual audit plan for FY 2026-27 is not approved yet.",
    });

    // Regenerating the v2 draft keeps the started branch's engagement.
    const regen = await as(maker, async () =>
      (await actions().generate)({
        fiscalYear: FY,
        autoCreateEngagements: true,
      }),
    );
    expect(regen).toMatchObject({
      success: true,
      data: { planId: v2, engagementsCount: 1, skippedCount: 1 },
    });
  });
});

describe("AnnualAuditPlan tenant isolation", () => {
  it("tenant B sees none of tenant A's annual plans through RLS", async () => {
    const b = createTenantClient(prisma, tenantB);
    expect(await b.annualAuditPlan.count()).toBe(0);
    const a = createTenantClient(prisma, tenantA);
    expect(await a.annualAuditPlan.count()).toBeGreaterThan(0);
  });

  it("the DAL lists nothing for tenant B", async () => {
    const years = await as(outsider, async () => {
      const { getAnnualPlanYears } = await import("@/data-access/annual-plans");
      return getAnnualPlanYears(outsider as never);
    });
    expect(years).toEqual([]);
  });

  it("tenant B cannot act on tenant A's version", async () => {
    const aPlan = await integrationOwner.annualAuditPlan.findFirstOrThrow({
      where: { tenantId: tenantA, status: "DRAFT" },
      select: { id: true },
    });
    const result = await as(outsider, async () =>
      (await actions().submit)({ annualPlanId: aPlan.id }),
    );
    expect(result).toEqual({
      success: false,
      error: "Annual plan not found.",
    });
  });
});
