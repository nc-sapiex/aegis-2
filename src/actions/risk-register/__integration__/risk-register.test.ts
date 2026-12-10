import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
} from "../../../../tests/integration/harness";

/**
 * Risk register + audit universe through the real actions, DAL and RLS.
 *
 * Happy path: entity → risk → KRI breach → bell row for the owner → plan
 * input. RLS: a second tenant's session and tenant-bound client see none of
 * it, and its actions cannot reach the first tenant's rows. The module flag
 * is set in tenant.settings.features (SaaS path; no license file in CI).
 */

const MANAGER_ROLES = ["RISK_HEAD", "SYSTEM_ADMIN"];

async function tenantWithModule(name: string, enabled: boolean) {
  const tenant = await createTenant(name);
  if (enabled) {
    await withFixtures(() =>
      integrationOwner.tenant.update({
        where: { id: tenant.id },
        data: { settings: { features: ["risk_register"] } },
      }),
    );
  }
  const user = await createUser(tenant.id, MANAGER_ROLES);
  return { tenantId: tenant.id, userId: user.id };
}

function signIn(t: { tenantId: string; userId: string }) {
  mockSessionModule(
    fakeSession({ id: t.userId, tenantId: t.tenantId, roles: MANAGER_ROLES }),
  );
}

describe("risk register and audit universe", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("records a risk, breaches a KRI, notifies the owner and feeds the plan", async () => {
    const a = await tenantWithModule("Alpha Cooperative Bank", true);
    signIn(a);
    const { createUniverseEntity } =
      await import("@/actions/audit-universe/entities");
    const { createRisk } = await import("../risks");
    const { createKri, recordKriValue } = await import("../kris");
    const { getRiskPlanInputs, getRiskDetail } =
      await import("@/data-access/risk-register");
    const { listUniverseEntities } =
      await import("@/data-access/audit-universe");

    const entity = await createUniverseEntity({
      entityType: "HO_DEPARTMENT",
      name: "Treasury Department",
      auditTypes: ["RBIA", "CONCURRENT"],
    });
    expect(entity.success).toBe(true);
    if (!entity.success) return;

    const risk = await createRisk({
      entityId: entity.data.id,
      riskStatement: "Investment limits breached without board approval",
      riskCategory: "MARKET",
      likelihood: 4,
      impact: 4,
      controlEffectiveness: "WEAK",
      riskOwnerId: a.userId,
    });
    expect(risk.success).toBe(true);
    if (!risk.success) return;

    const kri = await createKri({
      riskId: risk.data.id,
      name: "Non-SLR investment as % of deposits",
      unit: "%",
      direction: "HIGHER_IS_WORSE",
      frequency: "MONTHLY",
      thresholdLow: 8,
      thresholdHigh: 10,
      currentValue: 9,
    });
    expect(kri.success && kri.data.breachStatus).toBe("WARNING");
    if (!kri.success) return;

    const reading = await recordKriValue({ kriId: kri.data.id, value: 10.5 });
    expect(reading).toEqual({
      success: true,
      data: { breachStatus: "BREACH", newBreach: true },
    });

    const bell = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: a.tenantId, recipientId: a.userId },
    });
    expect(bell).toHaveLength(1);
    expect(bell[0].type).toBe("kri.breached");

    const detail = await getRiskDetail(a.tenantId, risk.data.id);
    expect(detail?.residualScore).toBe(3.4);
    expect(detail?.kris[0].breachStatus).toBe("BREACH");

    // 3.4 residual + 0.5 breach uplift = 3.9 → HIGH → 12 months.
    const plan = await getRiskPlanInputs(a.tenantId);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      compositeScore: 3.9,
      priority: "HIGH",
      frequencyMonths: 12,
    });

    const universe = await listUniverseEntities(a.tenantId);
    expect(universe[0].coverages.map((c) => c.auditType).sort()).toEqual([
      "CONCURRENT",
      "RBIA",
    ]);
  });

  it("keeps one tenant's register invisible and unreachable to another", async () => {
    const a = await tenantWithModule("Alpha Cooperative Bank", true);
    const b = await tenantWithModule("Beta Cooperative Bank", true);

    signIn(a);
    const { createUniverseEntity } =
      await import("@/actions/audit-universe/entities");
    const { createRisk } = await import("../risks");
    const entity = await createUniverseEntity({
      entityType: "VENDOR",
      name: "Cash management agency",
    });
    if (!entity.success) throw new Error(entity.error);
    const risk = await createRisk({
      entityId: entity.data.id,
      riskStatement: "Cash in transit losses not reported on time",
      riskCategory: "OPERATIONAL",
      likelihood: 3,
      impact: 4,
      controlEffectiveness: "ADEQUATE",
    });
    if (!risk.success) throw new Error(risk.error);

    // Tenant B's tenant-bound client: RLS hides A's rows even when asked by id.
    const { prismaForTenant } = await import("@/lib/prisma");
    const dbB = prismaForTenant(b.tenantId);
    expect(
      await dbB.riskRegister.count({ where: { tenantId: a.tenantId } }),
    ).toBe(0);
    expect(
      await dbB.auditUniverseEntity.count({ where: { tenantId: a.tenantId } }),
    ).toBe(0);
    // AuditUniverseCoverage is new in this wave: this line fails until its
    // RLS policy is generated with the merge migration — on purpose.
    expect(
      await dbB.auditUniverseCoverage.count({
        where: { tenantId: a.tenantId },
      }),
    ).toBe(0);

    const { listRisks, getRiskDetail } =
      await import("@/data-access/risk-register");
    expect(await listRisks(b.tenantId)).toEqual([]);
    expect(await getRiskDetail(b.tenantId, risk.data.id)).toBeNull();

    // Tenant B's session cannot write to A's risk or entity.
    vi.resetModules();
    signIn(b);
    const { updateRisk } = await import("../risks");
    const { saveCoverage } = await import("@/actions/audit-universe/coverage");
    expect(
      await updateRisk({ riskId: risk.data.id, status: "CLOSED" }),
    ).toEqual({ success: false, error: "Risk not found" });
    expect(
      await saveCoverage({
        entityId: entity.data.id,
        auditType: "STATUTORY",
        frequencyOverride: null,
        surpriseRequired: false,
        lastAuditDate: null,
      }),
    ).toEqual({ success: false, error: "Entity not found" });

    const untouched = await integrationOwner.riskRegister.findUniqueOrThrow({
      where: { id: risk.data.id },
      select: { status: true },
    });
    expect(untouched.status).toBe("OPEN");
  });

  it("refuses writes while the module flag is off", async () => {
    const c = await tenantWithModule("Gamma Cooperative Bank", false);
    signIn(c);
    const { createUniverseEntity } =
      await import("@/actions/audit-universe/entities");
    const result = await createUniverseEntity({
      entityType: "PROCESS",
      name: "Retail lending",
    });
    expect(result).toEqual({
      success: false,
      error: "The risk register module is not enabled for this bank.",
    });
    expect(
      await integrationOwner.auditUniverseEntity.count({
        where: { tenantId: c.tenantId },
      }),
    ).toBe(0);
  });
});
