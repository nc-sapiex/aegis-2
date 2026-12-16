import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  integrationOwner,
  withFixtures,
} from "../../../../tests/integration/harness";

async function seedBranch(tenantId: string, code: string) {
  return withFixtures(() =>
    integrationOwner.branch.create({
      data: { tenantId, code, name: code, city: "Pune", state: "MH" },
      select: { id: true },
    }),
  );
}

const ALL_OFF = {
  hasForex: false,
  hasCurrencyChest: false,
  hasGovtBusiness: false,
  hasAtm: false,
};

describe("branch business lines", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("saves business lines and writes a branch.updated audit row", async () => {
    const tenant = await createTenant();
    const admin = await createUser(tenant.id, ["SYSTEM_ADMIN"]);
    const branch = await seedBranch(tenant.id, "BR-001");

    mockSessionModule(
      fakeSession({
        id: admin.id,
        tenantId: tenant.id,
        roles: ["SYSTEM_ADMIN"],
      }),
    );
    const { updateBranchProfile } = await import("../manage-branch");

    const result = await updateBranchProfile({
      branchId: branch.id,
      ...ALL_OFF,
      hasLockers: true,
      loanProducts: ["GOLD"],
    });

    expect(result).toEqual({ success: true, data: null });
    const saved = await integrationOwner.branch.findUniqueOrThrow({
      where: { id: branch.id },
      select: { hasLockers: true, hasForex: true, loanProducts: true },
    });
    expect(saved).toEqual({
      hasLockers: true,
      hasForex: false,
      loanProducts: ["GOLD"],
    });
    const audit = await integrationOwner.auditLog.findMany({
      where: {
        tenantId: tenant.id,
        tableName: "Branch",
        recordId: branch.id,
        actionType: "branch.updated",
      },
    });
    expect(audit).toHaveLength(1);
  });

  it("refuses another tenant's branch and leaves it unchanged", async () => {
    const tenant = await createTenant("Admin Bank");
    const other = await createTenant("Other Bank");
    const admin = await createUser(tenant.id, ["SYSTEM_ADMIN"]);
    const otherBranch = await seedBranch(other.id, "BR-900");

    mockSessionModule(
      fakeSession({
        id: admin.id,
        tenantId: tenant.id,
        roles: ["SYSTEM_ADMIN"],
      }),
    );
    const { updateBranchProfile } = await import("../manage-branch");

    const result = await updateBranchProfile({
      branchId: otherBranch.id,
      hasLockers: true,
      loanProducts: ["GOLD"],
    });

    expect(result).toEqual({ success: false, error: "Branch not found." });
    const row = await integrationOwner.branch.findUniqueOrThrow({
      where: { id: otherBranch.id },
      select: { hasLockers: true, loanProducts: true },
    });
    expect(row).toEqual({ hasLockers: false, loanProducts: [] });
    const audit = await integrationOwner.auditLog.count({
      where: { recordId: otherBranch.id, actionType: "branch.updated" },
    });
    expect(audit).toBe(0);
  });

  it("a new engagement then auto-selects a gated module for that branch only", async () => {
    const tenant = await createTenant();
    const admin = await createUser(tenant.id, ["SYSTEM_ADMIN", "LEAD_AUDITOR"]);
    const withLockers = await seedBranch(tenant.id, "BR-001");
    const without = await seedBranch(tenant.id, "BR-002");
    const { planId, lockerModuleId } = await withFixtures(async () => {
      const plan = await integrationOwner.auditPlan.create({
        data: {
          tenantId: tenant.id,
          year: 2026,
          quarter: "Q1_APR_JUN",
          status: "PLANNED",
        },
        select: { id: true },
      });
      // A gated module from an installed, switched-on pack, as the library
      // installs it.
      const install = await integrationOwner.contentPackInstall.create({
        data: {
          tenantId: tenant.id,
          packCode: "ucb-lockers-atm",
          version: "1.0.0",
          contentHash: "a".repeat(64),
          installedById: admin.id,
        },
        select: { id: true },
      });
      const lockerModule = await integrationOwner.auditModule.create({
        data: {
          tenantId: tenant.id,
          code: "LKR-OPS",
          name: "Safe Deposit Lockers",
          domain: "DEPOSITS",
          kinds: ["CHECKLIST"],
          applicability: { hasLockers: true },
          packId: install.id,
          packVersion: "1.0.0",
          isActive: true,
        },
        select: { id: true },
      });
      return { planId: plan.id, lockerModuleId: lockerModule.id };
    });

    mockSessionModule(
      fakeSession({
        id: admin.id,
        tenantId: tenant.id,
        roles: ["SYSTEM_ADMIN", "LEAD_AUDITOR"],
      }),
    );
    const { updateBranchProfile } = await import("../manage-branch");
    const { createEngagement } =
      await import("../../audit-execution/create-engagement");

    const saved = await updateBranchProfile({
      branchId: withLockers.id,
      ...ALL_OFF,
      hasLockers: true,
      loanProducts: [],
    });
    expect(saved.success).toBe(true);

    const engagementIdFor = async (branchId: string, visit: number) => {
      const result = await createEngagement({
        auditPlanId: planId,
        branchId,
        auditNumber: `RBIA/2026-27/V${visit}`,
        auditType: "RBIA",
        visitNumber: visit,
        periodFrom: "2026-04-01",
        periodTo: "2026-06-30",
        scheduledStartDate: "2026-04-01",
        completionDate: "2026-06-30",
      });
      expect(result.success).toBe(true);
      const engagement =
        await integrationOwner.auditEngagement.findFirstOrThrow({
          where: { branchId },
          select: { id: true },
        });
      return engagement.id;
    };

    const first = await engagementIdFor(withLockers.id, 1);
    const second = await engagementIdFor(without.id, 2);

    const selected = async (engagementId: string) =>
      integrationOwner.engagementModule.findMany({
        where: { engagementId, moduleId: lockerModuleId },
        select: { packVersion: true, isAutoSelected: true },
      });
    expect(await selected(first)).toEqual([
      { packVersion: "1.0.0", isAutoSelected: true },
    ]);
    expect(await selected(second)).toEqual([]);
  });
});
