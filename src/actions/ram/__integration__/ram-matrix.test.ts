import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  integrationOwner,
  withFixtures,
  type AuthSessionLike,
} from "../../../../tests/integration/harness";

/**
 * RAM risk matrix on a real database: an assessment approved before the matrix
 * is the baseline, the next year is computed and approved by different people,
 * and the branch carries the matrix rating into the annual plan.
 */

let tenantId: string;
let branchId: string;
let otherBranchId: string;
let oldId: string;
let newId: string;
let maker: AuthSessionLike;
let checker: AuthSessionLike;

async function as<T>(
  session: AuthSessionLike,
  load: () => Promise<T>,
): Promise<T> {
  vi.resetModules();
  mockSessionModule(session);
  return load();
}

beforeAll(async () => {
  await resetDatabase();
  tenantId = (await createTenant("Tenant A")).id;
  const makerUser = await createUser(tenantId, ["AUDIT_MANAGER"]);
  const checkerUser = await createUser(tenantId, ["CAE"]);
  maker = fakeSession({
    id: makerUser.id,
    tenantId,
    roles: ["AUDIT_MANAGER"],
  });
  checker = fakeSession({ id: checkerUser.id, tenantId, roles: ["CAE"] });

  await withFixtures(async () => {
    const branch = (code: string, ramScore: number) =>
      integrationOwner.branch.create({
        data: {
          tenantId,
          code,
          name: `Branch ${code}`,
          city: "Pune",
          state: "Maharashtra",
          ramScore,
          auditFrequency: 18,
        },
      });
    branchId = (await branch("A002", 2.7)).id;
    otherBranchId = (await branch("A001", 3.2)).id;

    const param = (code: string, category: string, displayOrder: number) =>
      integrationOwner.ramParameterConfig.create({
        data: {
          tenantId,
          code,
          name: code,
          category,
          weight: 0.5,
          scoringCriteria: {},
          displayOrder,
        },
      });
    const business = await param("BR-01", "BUSINESS_RISK", 1);
    const control = await param("CR-01", "CONTROL_RISK", 2);
    const scores = (b: number, c: number) => ({
      create: [
        { paramConfigId: business.id, score: b },
        { paramConfigId: control.id, score: c },
      ],
    });

    oldId = (
      await integrationOwner.ramAssessment.create({
        data: {
          tenantId,
          branchId,
          assessmentYear: "2025-26",
          status: "APPROVED",
          compositeScore: 2.5,
          riskCategory: "MEDIUM",
          auditFrequency: 18,
          scores: scores(2, 3),
        },
      })
    ).id;
    newId = (
      await integrationOwner.ramAssessment.create({
        data: {
          tenantId,
          branchId,
          assessmentYear: "2026-27",
          status: "DRAFT",
          scores: scores(1.5, 4.5),
        },
      })
    ).id;
  });
});

afterAll(async () => {
  await integrationOwner.$disconnect();
});

describe("RAM risk matrix", () => {
  it("computes the rating and trend without touching the branch", async () => {
    const compute = await as(maker, () =>
      import("../compute-assessment").then((m) => m.computeRamAssessment),
    );
    const result = await compute({ assessmentId: newId });
    expect(result).toMatchObject({
      success: true,
      data: { riskCategory: "HIGH", auditFrequency: 12 },
    });

    const saved = await integrationOwner.ramAssessment.findUniqueOrThrow({
      where: { id: newId },
    });
    expect(Number(saved.businessRiskScore)).toBe(1.5);
    expect(Number(saved.controlRiskScore)).toBe(4.5);
    expect(saved).toMatchObject({
      businessRiskLevel: "LOW",
      controlRiskLevel: "HIGH",
      businessRiskTrend: "DECREASING",
      controlRiskTrend: "INCREASING",
      trendComparedToYear: "2025-26",
    });

    const branch = await integrationOwner.branch.findUniqueOrThrow({
      where: { id: branchId },
    });
    expect(branch.ramRating).toBeNull();
    expect(Number(branch.ramScore)).toBe(2.7);
  });

  it("publishes the rating on approval and leaves last year's record alone", async () => {
    const before = await integrationOwner.ramAssessment.findUniqueOrThrow({
      where: { id: oldId },
    });
    const approve = await as(checker, () =>
      import("../approve-assessment").then((m) => m.approveRamAssessment),
    );
    expect(await approve({ assessmentId: newId })).toMatchObject({
      success: true,
    });

    const branch = await integrationOwner.branch.findUniqueOrThrow({
      where: { id: branchId },
    });
    expect(branch).toMatchObject({
      ramRating: "HIGH",
      ramRiskIncreasing: true,
      auditFrequency: 12,
    });
    expect(
      await integrationOwner.ramAssessment.findUniqueOrThrow({
        where: { id: oldId },
      }),
    ).toEqual(before);
  });

  it("puts the highest rating first in the annual plan", async () => {
    const schedules = await as(maker, () =>
      import("@/data-access/audit-plans").then((m) =>
        m.getBranchesForAnnualPlan(maker as never, "2026-27"),
      ),
    );
    expect(schedules.map((s) => [s.branchId, s.priority])).toEqual([
      [branchId, "HIGH"],
      // Never approved under the matrix: keeps the rating its 3.2 gives.
      [otherBranchId, "MEDIUM"],
    ]);
  });

  it("lets an assessment computed before the matrix be rescored after the parameters change", async () => {
    const [legacyId, addedId] = await withFixtures(async () => {
      const params = await integrationOwner.ramParameterConfig.findMany({
        where: { tenantId },
        orderBy: { displayOrder: "asc" },
      });
      const legacy = await integrationOwner.ramAssessment.create({
        data: {
          tenantId,
          branchId: otherBranchId,
          assessmentYear: "2026-27",
          status: "COMPUTED",
          compositeScore: 3,
          riskCategory: "MEDIUM",
          auditFrequency: 18,
          computedById: maker.user.id,
          scores: {
            create: params.map((p) => ({ paramConfigId: p.id, score: 3 })),
          },
        },
      });
      // One control parameter is retired and another takes its place.
      await integrationOwner.ramParameterConfig.update({
        where: { id: params[1].id },
        data: { isActive: false },
      });
      const added = await integrationOwner.ramParameterConfig.create({
        data: {
          tenantId,
          code: "CR-02",
          name: "CR-02",
          category: "CONTROL_RISK",
          weight: 0.5,
          scoringCriteria: {},
          displayOrder: 3,
        },
      });
      return [legacy.id, added.id];
    });

    const actions = await as(maker, async () => ({
      ...(await import("../save-scores")),
      ...(await import("../compute-assessment")),
    }));
    const compute = () =>
      actions.computeRamAssessment({ assessmentId: legacyId });
    const save = () =>
      actions.saveRamScores({
        assessmentId: legacyId,
        scores: [{ paramConfigId: addedId, score: 4 }],
      });

    expect(await compute()).toMatchObject({ success: false });
    expect(await save()).toMatchObject({ success: true });
    expect(await compute()).toMatchObject({ success: true });
    // Rated by the matrix now, so scoring is closed again.
    expect(await save()).toMatchObject({ success: false });

    const approve = await as(checker, () =>
      import("../approve-assessment").then((m) => m.approveRamAssessment),
    );
    expect(await approve({ assessmentId: legacyId })).toMatchObject({
      success: true,
    });
  });
});
