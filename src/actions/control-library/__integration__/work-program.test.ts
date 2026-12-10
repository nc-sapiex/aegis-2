import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addTeamMember,
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
} from "../../../../tests/integration/harness";
import { MODULE_FLAGS } from "@/lib/module-flags";

/**
 * M9 work program end to end against a real database, under RLS:
 * generate from the library (area filter + mandatory key control + branch
 * type), idempotent re-run, conclude a test ineffective, raise an
 * observation (audited table) from it, and refuse when the flag is off.
 */

async function seed(features: string[]) {
  const tenant = await createTenant("Controls Bank");
  await withFixtures(() =>
    integrationOwner.tenant.update({
      where: { id: tenant.id },
      data: { settings: { features } },
    }),
  );
  const lead = await createUser(tenant.id, ["LEAD_AUDITOR"]);

  const fx = await withFixtures(async () => {
    const branch = await integrationOwner.branch.create({
      data: {
        tenantId: tenant.id,
        code: "BR-01",
        name: "Shivajinagar",
        city: "Pune",
        state: "MH",
        type: "Branch",
      },
    });
    const plan = await integrationOwner.auditPlan.create({
      data: { tenantId: tenant.id, year: 2026, quarter: "Q1_APR_JUN" },
    });
    const engagement = await integrationOwner.auditEngagement.create({
      data: {
        tenantId: tenant.id,
        auditPlanId: plan.id,
        branchId: branch.id,
        status: "IN_PROGRESS",
      },
    });
    const auditModule = await integrationOwner.auditModule.create({
      data: {
        tenantId: tenant.id,
        code: "CSH",
        name: "Cash",
        domain: "CREDIT",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
    });

    const cash = await integrationOwner.controlLibrary.create({
      data: {
        tenantId: tenant.id,
        controlCode: "CASH-CTL-001",
        processArea: "CASH_OPS",
        controlType: "DETECTIVE",
        frequency: "DAILY",
        description: "Second officer verifies cash balance at close",
        controlObjective: "Cash on hand agrees with the books daily",
      },
    });
    const lending = await integrationOwner.controlLibrary.create({
      data: {
        tenantId: tenant.id,
        controlCode: "CRD-CTL-001",
        processArea: "LENDING",
        controlType: "PREVENTIVE",
        frequency: "TRANSACTION",
        description: "Sanction within delegated power",
        isKeyControl: true,
      },
    });
    const headOffice = await integrationOwner.controlLibrary.create({
      data: {
        tenantId: tenant.id,
        controlCode: "TRY-CTL-001",
        processArea: "TREASURY",
        controlType: "PREVENTIVE",
        frequency: "DAILY",
        description: "Deal limits checked",
        isKeyControl: true,
        branchTypes: ["Head Office"],
      },
    });
    const procs = await Promise.all([
      integrationOwner.testProcedure.create({
        data: {
          tenantId: tenant.id,
          controlId: cash.id,
          name: "Design walkthrough",
          testType: "DESIGN",
          description: "Walk through the closing procedure",
        },
      }),
      integrationOwner.testProcedure.create({
        data: {
          tenantId: tenant.id,
          controlId: cash.id,
          name: "Vouch 25 days of cash verification",
          testType: "OPERATING",
          description: "Sample 25 days and check signatures",
          sampleSize: 25,
        },
      }),
      integrationOwner.testProcedure.create({
        data: {
          tenantId: tenant.id,
          controlId: lending.id,
          name: "Sanction power check",
          description: "Sample 10 sanctions",
        },
      }),
      integrationOwner.testProcedure.create({
        data: {
          tenantId: tenant.id,
          controlId: headOffice.id,
          name: "Deal limit check",
          description: "Sample deals",
        },
      }),
    ]);
    return { engagement, auditModule, procs };
  });

  await addTeamMember(tenant.id, fx.engagement.id, lead.id, "LEAD_AUDITOR");
  return { tenantId: tenant.id, lead, ...fx };
}

describe("control library work program (integration)", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("generates, concludes and raises an observation from an ineffective test", async () => {
    const s = await seed(["core", MODULE_FLAGS.controlLibrary]);
    mockSessionModule(
      fakeSession({
        id: s.lead.id,
        tenantId: s.tenantId,
        roles: ["LEAD_AUDITOR"],
      }),
    );
    const {
      generateWorkProgram,
      updateWorkProgramItem,
      raiseObservationFromWorkProgramItem,
    } = await import("../work-program");

    const first = await generateWorkProgram({
      engagementId: s.engagement.id,
      processAreas: ["CASH_OPS"],
    });
    // two cash procedures + the lending key control; the Head Office-only
    // key control does not apply to a "Branch".
    expect(first).toEqual({
      success: true,
      data: { created: 3, controls: 2, mandatoryKeyControls: 1 },
    });

    const again = await generateWorkProgram({
      engagementId: s.engagement.id,
      processAreas: ["CASH_OPS"],
    });
    expect(again.success && again.data.created).toBe(0);

    const items = await integrationOwner.workProgramItem.findMany({
      where: { engagementId: s.engagement.id },
    });
    expect(items).toHaveLength(3);
    const vouch = items.find((i) => i.testProcedureId === s.procs[1].id)!;

    const concluded = await updateWorkProgramItem({
      itemId: vouch.id,
      assignedToId: s.lead.id,
      status: "COMPLETED",
      result: "INEFFECTIVE",
      findings: "4 of 25 days carry no second signature",
      workpaperRef: "https://dms.example.test/wp/cash-04",
      actualSampleSize: 25,
    });
    expect(concluded.success).toBe(true);

    const raised = await raiseObservationFromWorkProgramItem({
      itemId: vouch.id,
      moduleId: s.auditModule.id,
      severity: "HIGH",
      pertainsTo: "OPERATIONS",
      title: "Daily cash verification not countersigned",
      recommendation: "Enforce the second-officer countersignature.",
    });
    expect(raised.success).toBe(true);
    if (!raised.success) return;

    const observation = await integrationOwner.observation.findUniqueOrThrow({
      where: { id: raised.data.observationId },
    });
    expect(observation).toMatchObject({
      tenantId: s.tenantId,
      engagementId: s.engagement.id,
      status: "DRAFT",
      createdById: s.lead.id,
    });
    expect(observation.description).toContain("no second signature");

    const linked = await integrationOwner.workProgramItem.findUniqueOrThrow({
      where: { id: vouch.id },
    });
    expect(linked.raisedObservationId).toBe(observation.id);

    // Observation is audited: the trigger wrote a row with the business action.
    const audit = await integrationOwner.auditLog.findFirst({
      where: { tableName: "Observation", recordId: observation.id },
    });
    expect(audit?.actionType).toBe("observation.created");

    const second = await raiseObservationFromWorkProgramItem({
      itemId: vouch.id,
      moduleId: s.auditModule.id,
      severity: "HIGH",
      pertainsTo: "OPERATIONS",
      title: "Duplicate",
      recommendation: "Duplicate",
    });
    expect(second.success).toBe(false);
  });

  it("refuses every write while the control_library flag is off", async () => {
    const s = await seed(["core"]);
    mockSessionModule(
      fakeSession({
        id: s.lead.id,
        tenantId: s.tenantId,
        roles: ["LEAD_AUDITOR"],
      }),
    );
    const { generateWorkProgram } = await import("../work-program");

    const res = await generateWorkProgram({ engagementId: s.engagement.id });
    expect(res.success).toBe(false);
    expect(
      await integrationOwner.workProgramItem.count({
        where: { engagementId: s.engagement.id },
      }),
    ).toBe(0);
  });

  it("cannot reach another tenant's engagement", async () => {
    const s = await seed(["core", MODULE_FLAGS.controlLibrary]);
    const other = await createTenant("Other Bank");
    await withFixtures(() =>
      integrationOwner.tenant.update({
        where: { id: other.id },
        data: { settings: { features: ["core", MODULE_FLAGS.controlLibrary] } },
      }),
    );
    const intruder = await createUser(other.id, ["LEAD_AUDITOR"]);
    mockSessionModule(
      fakeSession({
        id: intruder.id,
        tenantId: other.id,
        roles: ["LEAD_AUDITOR"],
      }),
    );
    const { generateWorkProgram } = await import("../work-program");

    const res = await generateWorkProgram({ engagementId: s.engagement.id });
    expect(res).toEqual({ success: false, error: "Engagement not found." });
  });
});
