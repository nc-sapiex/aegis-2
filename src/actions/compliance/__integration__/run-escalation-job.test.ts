import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  integrationOwner,
  withFixtures,
} from "../../../../tests/integration/harness";

async function seedOverdueComplianceItem(
  tenantId: string,
  daysOverdue: number,
) {
  return withFixtures(async () => {
    const branch = await integrationOwner.branch.create({
      data: {
        tenantId,
        code: "BR-001",
        name: "Main",
        city: "Pune",
        state: "MH",
      },
      select: { id: true },
    });
    const user = await createUser(tenantId, ["AUDITOR"]);
    const auditModule = await integrationOwner.auditModule.create({
      data: {
        tenantId,
        code: "CRD",
        name: "Credit",
        domain: "CREDIT",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
      select: { id: true },
    });
    const observation = await integrationOwner.observation.create({
      data: {
        tenantId,
        title: "Overdue item",
        description: "d",
        pertainsTo: "OPERATIONS",
        recommendation: "r",
        severity: "HIGH",
        status: "ISSUED",
        branchId: branch.id,
        moduleId: auditModule.id,
        createdById: user.id,
      },
      select: { id: true },
    });
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() - daysOverdue);

    return integrationOwner.complianceItem.create({
      data: {
        tenantId,
        observationId: observation.id,
        branchId: branch.id,
        status: "OPEN",
        dueDate,
        escalationLevel: 0,
        daysOpen: daysOverdue,
      },
      select: { id: true },
    });
  });
}

describe("runEscalationJobInternal", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("raises the escalation level of an overdue item", async () => {
    const tenant = await createTenant();
    const item = await seedOverdueComplianceItem(tenant.id, 45);

    const { runEscalationJobInternal } = await import("../run-escalation-job");
    const result = await runEscalationJobInternal(tenant.id);

    expect(result.success).toBe(true);
    const after = await integrationOwner.complianceItem.findUniqueOrThrow({
      where: { id: item.id },
      select: { escalationLevel: true },
    });
    expect(after.escalationLevel).toBeGreaterThan(0);
  });

  it("writes a bell row beside each escalation email row", async () => {
    const tenant = await createTenant();
    await seedOverdueComplianceItem(tenant.id, 45); // L2: Zonal Auditor
    const zonal = await createUser(tenant.id, ["ZONAL_AUDITOR"]);

    const { runEscalationJobInternal } = await import("../run-escalation-job");
    await runEscalationJobInternal(tenant.id);

    const queued = await integrationOwner.notificationQueue.findMany({
      where: { recipientId: zonal.id },
      select: { type: true },
    });
    expect(queued).toEqual([{ type: "OVERDUE_ESCALATION" }]);
    const bell = await integrationOwner.inAppNotification.findMany({
      where: { recipientId: zonal.id },
    });
    expect(bell).toHaveLength(1);
    expect(bell[0]).toMatchObject({
      tenantId: tenant.id,
      type: "OVERDUE_ESCALATION",
      title: "Compliance overdue: Overdue item, Main",
      href: "/compliance",
    });
  });

  it("touches no other tenant's items", async () => {
    const one = await createTenant("Bank One");
    const two = await createTenant("Bank Two");
    await seedOverdueComplianceItem(one.id, 45);
    const untouched = await seedOverdueComplianceItem(two.id, 45);

    const { runEscalationJobInternal } = await import("../run-escalation-job");
    await runEscalationJobInternal(one.id);

    const after = await integrationOwner.complianceItem.findUniqueOrThrow({
      where: { id: untouched.id },
      select: { escalationLevel: true },
    });
    expect(after.escalationLevel).toBe(0);
  });

  it("is a no-op for a tenant with no open items", async () => {
    const tenant = await createTenant();
    const { runEscalationJobInternal } = await import("../run-escalation-job");
    const result = await runEscalationJobInternal(tenant.id);
    expect(result.success).toBe(true);
  });
});
