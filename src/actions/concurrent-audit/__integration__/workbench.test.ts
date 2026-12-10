import { describe, it, expect, beforeEach, vi } from "vitest";
import { periodContaining } from "@/lib/concurrent-audit-engine";
import { MODULE_FLAGS } from "@/lib/module-flags";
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
 * Concurrent audit rapid entry against a real database (SDD M15, p.60):
 * a serious irregularity writes its escalation row and the CAE and audit
 * manager bell rows in the same transaction as the entry, stays locked
 * afterwards, and an exception comes back with a de-duplication suggestion
 * for the open RBIA observation of the same branch. Only the assigned
 * auditor may write.
 */

const today = new Date().toISOString().slice(0, 10);
const period = periodContaining(today, "MONTHLY");

async function seed() {
  const tenant = await createTenant();
  const tenantId = tenant.id;
  const auditor = await createUser(tenantId, ["CONCURRENT_AUDITOR"]);
  const otherAuditor = await createUser(tenantId, ["CONCURRENT_AUDITOR"]);
  const cae = await createUser(tenantId, ["CAE"]);
  const manager = await createUser(tenantId, ["AUDIT_MANAGER"]);

  return withFixtures(async () => {
    await integrationOwner.tenant.update({
      where: { id: tenantId },
      data: { settings: { features: [MODULE_FLAGS.concurrentAudit] } },
    });
    const branch = await integrationOwner.branch.create({
      data: {
        tenantId,
        code: "BR-101",
        name: "Kothrud",
        city: "Pune",
        state: "MH",
      },
      select: { id: true },
    });
    const template = await integrationOwner.concurrentAuditTemplate.create({
      data: {
        tenantId,
        scopeArea: "CASH",
        name: "Cash & vault",
        checklistItems: [
          {
            code: "CSH-01",
            text: "Cash balance held within the branch retention limit",
          },
          {
            code: "CSH-02",
            text: "Vault opened and closed under joint custody",
          },
        ],
      },
      select: { id: true },
    });
    const assignment = await integrationOwner.concurrentAuditAssignment.create({
      data: {
        tenantId,
        auditorId: auditor.id,
        branchId: branch.id,
        periodicity: "MONTHLY",
        templateIds: [template.id],
        startDate: new Date("2026-01-01T00:00:00Z"),
        createdById: cae.id,
      },
      select: { id: true },
    });
    const area = await integrationOwner.auditArea.create({
      data: { tenantId, name: "Cash Management" },
      select: { id: true },
    });
    const auditModule = await integrationOwner.auditModule.create({
      data: {
        tenantId,
        code: "CASH",
        name: "Cash",
        domain: "OTHER",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
      select: { id: true },
    });
    const observation = await integrationOwner.observation.create({
      data: {
        tenantId,
        title: "Cash retention limit exceeded",
        description:
          "Vault cash exceeded the approved retention limit on several days without HO approval.",
        recommendation: "Remit excess cash daily",
        severity: "HIGH",
        status: "ISSUED",
        pertainsTo: "OPERATIONS",
        moduleId: auditModule.id,
        branchId: branch.id,
        auditAreaId: area.id,
        createdById: cae.id,
      },
      select: { id: true },
    });
    return {
      tenantId,
      auditor,
      otherAuditor,
      cae,
      manager,
      templateId: template.id,
      assignmentId: assignment.id,
      observationId: observation.id,
    };
  });
}

describe("concurrent audit workbench", () => {
  let fx: Awaited<ReturnType<typeof seed>>;

  beforeEach(async () => {
    vi.resetModules();
    await resetDatabase();
    fx = await seed();
  });

  async function actionsAs(userId: string, roles: string[]) {
    mockSessionModule(
      fakeSession({ id: userId, tenantId: fx.tenantId, roles }),
    );
    return import("../workbench");
  }

  it("escalates a serious irregularity in the same transaction and locks it", async () => {
    const { saveConcurrentEntry } = await actionsAs(fx.auditor.id, [
      "CONCURRENT_AUDITOR",
    ]);

    const res = await saveConcurrentEntry({
      assignmentId: fx.assignmentId,
      periodStart: period.start,
      templateId: fx.templateId,
      checkpointCode: "CSH-01",
      status: "SERIOUS_IRREGULARITY",
      amount: 1250000,
      remarks: "Cash of ₹12.5 lakh held overnight outside the vault.",
    });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.escalated).toBe(true);

    const escalations =
      await integrationOwner.concurrentAuditEscalation.findMany({
        where: { tenantId: fx.tenantId },
      });
    expect(escalations).toHaveLength(1);
    expect([...escalations[0].recipientIds].sort()).toEqual(
      [fx.cae.id, fx.manager.id].sort(),
    );
    expect(escalations[0].escalatedAt).toBeInstanceOf(Date);

    const bell = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: fx.tenantId },
      select: { recipientId: true, type: true, href: true },
    });
    expect(bell.map((b) => b.recipientId).sort()).toEqual(
      [fx.cae.id, fx.manager.id].sort(),
    );
    expect(bell[0].type).toBe("concurrent_audit.serious_irregularity");
    expect(bell[0].href).toContain(fx.assignmentId);

    // Locked: the record the CAE was told about cannot be downgraded.
    const downgrade = await saveConcurrentEntry({
      assignmentId: fx.assignmentId,
      periodStart: period.start,
      templateId: fx.templateId,
      checkpointCode: "CSH-01",
      status: "SATISFACTORY",
      amount: null,
      remarks: null,
    });
    expect(downgrade.success).toBe(false);
    expect(
      await integrationOwner.concurrentAuditEscalation.count({
        where: { tenantId: fx.tenantId },
      }),
    ).toBe(1);
  });

  it("suggests linking an exception to the open RBIA observation", async () => {
    const { saveConcurrentEntry, linkConcurrentEntry } = await actionsAs(
      fx.auditor.id,
      ["CONCURRENT_AUDITOR"],
    );

    const res = await saveConcurrentEntry({
      assignmentId: fx.assignmentId,
      periodStart: period.start,
      templateId: fx.templateId,
      checkpointCode: "CSH-01",
      status: "EXCEPTION",
      amount: null,
      remarks: "Vault cash exceeded the retention limit, no HO approval.",
    });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.escalated).toBe(false);
    expect(res.data.suggestions.map((s) => s.observationId)).toContain(
      fx.observationId,
    );

    const link = await linkConcurrentEntry({
      entryId: res.data.entryId,
      observationId: fx.observationId,
    });
    expect(link.success).toBe(true);
    const entry = await integrationOwner.concurrentAuditEntry.findFirst({
      where: { id: res.data.entryId, tenantId: fx.tenantId },
      select: { linkedObservationId: true },
    });
    expect(entry?.linkedObservationId).toBe(fx.observationId);
  });

  it("requires remarks for an exception and refuses an auditor not assigned", async () => {
    const own = await actionsAs(fx.auditor.id, ["CONCURRENT_AUDITOR"]);
    const bare = await own.saveConcurrentEntry({
      assignmentId: fx.assignmentId,
      periodStart: period.start,
      templateId: fx.templateId,
      checkpointCode: "CSH-02",
      status: "EXCEPTION",
      amount: null,
      remarks: "",
    });
    expect(bare.success).toBe(false);

    vi.resetModules();
    const other = await actionsAs(fx.otherAuditor.id, ["CONCURRENT_AUDITOR"]);
    const res = await other.saveConcurrentEntry({
      assignmentId: fx.assignmentId,
      periodStart: period.start,
      templateId: fx.templateId,
      checkpointCode: "CSH-02",
      status: "SATISFACTORY",
      amount: null,
      remarks: null,
    });
    expect(res).toEqual({ success: false, error: "Assignment not found" });
  });

  it("marks the rest satisfactory and submits the period", async () => {
    const { markRemainingSatisfactory, submitConcurrentPeriod } =
      await actionsAs(fx.auditor.id, ["CONCURRENT_AUDITOR"]);
    const ref = { assignmentId: fx.assignmentId, periodStart: period.start };

    const marked = await markRemainingSatisfactory(ref);
    expect(marked).toEqual({ success: true, data: { created: 2 } });

    expect(await submitConcurrentPeriod(ref)).toEqual({
      success: true,
      data: null,
    });
    const again = await submitConcurrentPeriod(ref);
    expect(again.success).toBe(false);
  });
});
