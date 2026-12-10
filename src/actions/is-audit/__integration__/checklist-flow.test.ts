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

/**
 * M18 IS audit: start a seeded checklist on an IS / EDP engagement, record an
 * exception, raise it as an observation, and check the flag and tenant guards.
 */

async function seedIsEngagement(tenantId: string, enableFlag = true) {
  return withFixtures(async () => {
    if (enableFlag) {
      await integrationOwner.tenant.update({
        where: { id: tenantId },
        data: { settings: { features: ["is_audit"] } },
      });
    }
    const plan = await integrationOwner.auditPlan.create({
      data: { tenantId, year: 2026, quarter: "Q3_OCT_DEC", status: "PLANNED" },
      select: { id: true },
    });
    const engagement = await integrationOwner.auditEngagement.create({
      data: {
        tenantId,
        auditPlanId: plan.id,
        auditNumber: "IS/2026-27/HO/V1",
        auditType: "IS_EDP",
        status: "PLANNED",
      },
      select: { id: true },
    });
    const app = await integrationOwner.applicationInventory.create({
      data: {
        tenantId,
        appName: "Core Banking",
        appType: "CBS",
        hostingType: "MANAGED_SERVICE",
        criticality: "CRITICAL",
        dataClassification: "RESTRICTED",
        vendor: "Example Tech",
      },
      select: { id: true },
    });
    return { engagementId: engagement.id, applicationId: app.id };
  });
}

describe("IS audit checklist flow", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("answers an item, raises the exception as an observation, and completes", async () => {
    const tenant = await createTenant("IS Bank");
    const auditor = await createUser(tenant.id, ["IS_AUDITOR"]);
    const refs = await seedIsEngagement(tenant.id);
    mockSessionModule(
      fakeSession({
        id: auditor.id,
        tenantId: tenant.id,
        roles: ["IS_AUDITOR"],
      }),
    );
    const {
      startChecklist,
      saveChecklistResponse,
      raiseObservationFromItem,
      completeChecklist,
    } = await import("../checklists");

    const started = await startChecklist({
      engagementId: refs.engagementId,
      templateCode: "IS-UAM",
      applicationId: refs.applicationId,
    });
    expect(started.success).toBe(true);
    if (!started.success) return;
    const checklistId = started.data.id;

    const duplicate = await startChecklist({
      engagementId: refs.engagementId,
      templateCode: "IS-UAM",
      applicationId: refs.applicationId,
    });
    expect(duplicate.success).toBe(false);

    const noEvidence = await saveChecklistResponse({
      checklistId,
      code: "UAM-03",
      response: "COMPLIANT",
    });
    expect(noEvidence.success).toBe(false);

    const exception = await saveChecklistResponse({
      checklistId,
      code: "UAM-03",
      response: "NON_COMPLIANT",
      evidence: "User-role matrix extract",
      remarks: "Three users hold both maker and checker roles for NEFT.",
    });
    expect(exception).toEqual({ success: true, data: null });

    const raised = await raiseObservationFromItem({
      checklistId,
      code: "UAM-03",
    });
    expect(raised.success).toBe(true);
    if (!raised.success) return;

    const observation = await integrationOwner.observation.findUniqueOrThrow({
      where: { id: raised.data.observationId },
      include: { module: { select: { code: true, isActive: true } } },
    });
    expect(observation).toMatchObject({
      tenantId: tenant.id,
      engagementId: refs.engagementId,
      status: "DRAFT",
      severity: "CRITICAL",
      pertainsTo: "IT",
      createdById: auditor.id,
    });
    // IS observations hang off an inactive module RBIA engagements never pick up.
    expect(observation.module).toEqual({ code: "IS_EDP", isActive: false });

    const again = await raiseObservationFromItem({
      checklistId,
      code: "UAM-03",
    });
    expect(again.success).toBe(false);

    // Answer the rest compliant, then complete.
    const stored = await integrationOwner.isAuditChecklist.findUniqueOrThrow({
      where: { id: checklistId },
    });
    const items = stored.items as Array<{
      code: string;
      observationId: string | null;
    }>;
    expect(items.find((i) => i.code === "UAM-03")?.observationId).toBe(
      raised.data.observationId,
    );
    for (const item of items.filter((i) => i.code !== "UAM-03")) {
      const r = await saveChecklistResponse({
        checklistId,
        code: item.code,
        response: "COMPLIANT",
        evidence: "Reviewed",
      });
      expect(r.success).toBe(true);
    }

    const completed = await completeChecklist(checklistId);
    expect(completed).toEqual({
      success: true,
      data: { overallRating: "UNSATISFACTORY" },
    });
    const app = await integrationOwner.applicationInventory.findUniqueOrThrow({
      where: { id: refs.applicationId },
      select: { lastIsAuditDate: true },
    });
    expect(app.lastIsAuditDate).not.toBeNull();

    // A completed checklist no longer takes answers.
    const late = await saveChecklistResponse({
      checklistId,
      code: "UAM-01",
      response: "PARTIAL",
      remarks: "late",
    });
    expect(late.success).toBe(false);
  });

  it("refuses writes while the is_audit flag is off", async () => {
    const tenant = await createTenant("Flag Off Bank");
    const auditor = await createUser(tenant.id, ["IS_AUDITOR"]);
    const refs = await seedIsEngagement(tenant.id, false);
    mockSessionModule(
      fakeSession({
        id: auditor.id,
        tenantId: tenant.id,
        roles: ["IS_AUDITOR"],
      }),
    );
    const { startChecklist } = await import("../checklists");

    const result = await startChecklist({
      engagementId: refs.engagementId,
      templateCode: "IS-CBS",
      applicationId: null,
    });
    expect(result).toEqual({
      success: false,
      error: "The IS audit module is not enabled for this bank.",
    });
    expect(await integrationOwner.isAuditChecklist.count()).toBe(0);
  });

  it("refuses a checklist on another tenant's engagement", async () => {
    const attacker = await createTenant("Attacker Bank");
    const victim = await createTenant("Victim Bank");
    const auditor = await createUser(attacker.id, ["IS_AUDITOR"]);
    await seedIsEngagement(attacker.id);
    const victimRefs = await seedIsEngagement(victim.id);
    mockSessionModule(
      fakeSession({
        id: auditor.id,
        tenantId: attacker.id,
        roles: ["IS_AUDITOR"],
      }),
    );
    const { startChecklist } = await import("../checklists");

    const result = await startChecklist({
      engagementId: victimRefs.engagementId,
      templateCode: "IS-CBS",
      applicationId: null,
    });
    expect(result.success).toBe(false);
    expect(
      await integrationOwner.isAuditChecklist.count({
        where: { engagementId: victimRefs.engagementId },
      }),
    ).toBe(0);
  });
});
