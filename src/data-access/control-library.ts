import "server-only";
import { prismaForTenant } from "./prisma";

/**
 * Control library, test procedures and engagement work programs (SDD M9).
 *
 * Reads only. Every query names tenantId; every returned row is checked
 * against it (step 4 of the DAL pattern). Writes live in
 * src/actions/control-library/ and run inside withAuditedMutation.
 */

function assertTenant(
  rows: readonly { tenantId: string }[],
  tenantId: string,
  where: string,
): void {
  if (rows.some((row) => row.tenantId !== tenantId)) {
    console.error(`CRITICAL: Tenant ID mismatch in ${where}`, {
      expected: tenantId,
    });
    throw new Error("Data isolation violation detected");
  }
}

// ---- Control library ------------------------------------------------------------

export interface ControlListRow {
  id: string;
  controlCode: string;
  processArea: string;
  controlObjective: string | null;
  description: string;
  controlType: string;
  frequency: string;
  owner: string | null;
  isKeyControl: boolean;
  isActive: boolean;
  branchTypes: string[];
  riskStatement: string | null;
  procedureCount: number;
  lastTestedDate: Date | null;
}

export async function listControls(
  tenantId: string,
  options: { includeInactive?: boolean } = {},
): Promise<ControlListRow[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.controlLibrary.findMany({
    where: {
      tenantId,
      ...(options.includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ processArea: "asc" }, { controlCode: "asc" }],
    select: {
      id: true,
      tenantId: true,
      controlCode: true,
      processArea: true,
      controlObjective: true,
      description: true,
      controlType: true,
      frequency: true,
      owner: true,
      isKeyControl: true,
      isActive: true,
      branchTypes: true,
      lastTestedDate: true,
      riskRegister: { select: { riskStatement: true } },
      _count: { select: { testProcedures: { where: { tenantId } } } },
    },
  });
  assertTenant(rows, tenantId, "listControls");

  return rows.map((r) => ({
    id: r.id,
    controlCode: r.controlCode,
    processArea: r.processArea,
    controlObjective: r.controlObjective,
    description: r.description,
    controlType: r.controlType,
    frequency: r.frequency,
    owner: r.owner,
    isKeyControl: r.isKeyControl,
    isActive: r.isActive,
    branchTypes: r.branchTypes,
    riskStatement: r.riskRegister?.riskStatement ?? null,
    procedureCount: r._count.testProcedures,
    lastTestedDate: r.lastTestedDate,
  }));
}

export async function getControlDetail(tenantId: string, controlId: string) {
  const db = prismaForTenant(tenantId);
  const control = await db.controlLibrary.findFirst({
    where: { id: controlId, tenantId },
    include: {
      riskRegister: { select: { id: true, riskStatement: true } },
      testProcedures: {
        where: { tenantId },
        orderBy: [{ testType: "asc" }, { createdAt: "asc" }],
      },
    },
  });
  if (!control) return null;
  assertTenant(
    [control, ...control.testProcedures],
    tenantId,
    "getControlDetail",
  );
  return control;
}

/** Drill-down from aggregate scores to individual test results (SDD p.45). */
export async function getControlTestHistory(
  tenantId: string,
  controlId: string,
) {
  const db = prismaForTenant(tenantId);
  const rows = await db.workProgramItem.findMany({
    where: { tenantId, testProcedure: { controlId, tenantId } },
    orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      tenantId: true,
      engagementId: true,
      status: true,
      result: true,
      findings: true,
      workpaperRef: true,
      completedAt: true,
      raisedObservationId: true,
      testProcedure: { select: { name: true, testType: true } },
      engagement: {
        select: {
          auditNumber: true,
          branch: { select: { name: true, code: true } },
        },
      },
    },
  });
  assertTenant(rows, tenantId, "getControlTestHistory");
  return rows;
}

export type ControlTestHistoryRow = Awaited<
  ReturnType<typeof getControlTestHistory>
>[number];

// ---- Form options ---------------------------------------------------------------

export async function getControlFormOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const [risks, areas, branches, controls] = await Promise.all([
    db.riskRegister.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { id: true, tenantId: true, riskStatement: true },
    }),
    db.auditArea.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
      select: { id: true, tenantId: true, name: true },
    }),
    db.branch.findMany({
      where: { tenantId, type: { not: null } },
      distinct: ["type"],
      select: { tenantId: true, type: true },
    }),
    db.controlLibrary.findMany({
      where: { tenantId },
      distinct: ["processArea"],
      select: { tenantId: true, processArea: true },
    }),
  ]);
  assertTenant(
    [...risks, ...areas, ...branches, ...controls],
    tenantId,
    "getControlFormOptions",
  );
  return {
    risks: risks.map((r) => ({ id: r.id, label: r.riskStatement })),
    auditAreas: areas.map((a) => ({ id: a.id, label: a.name })),
    branchTypes: branches
      .map((b) => b.type)
      .filter((t): t is string => Boolean(t))
      .sort(),
    processAreas: controls.map((c) => c.processArea).sort(),
  };
}

export type ControlFormOptions = Awaited<
  ReturnType<typeof getControlFormOptions>
>;

// ---- Work program -----------------------------------------------------------------

export async function getWorkProgram(tenantId: string, engagementId: string) {
  const db = prismaForTenant(tenantId);
  const items = await db.workProgramItem.findMany({
    where: { tenantId, engagementId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      tenantId: true,
      status: true,
      result: true,
      findings: true,
      workpaperRef: true,
      actualSampleSize: true,
      assignedToId: true,
      completedAt: true,
      raisedObservationId: true,
      testProcedure: {
        select: {
          id: true,
          procedureCode: true,
          name: true,
          description: true,
          testType: true,
          sampleMethodology: true,
          sampleSize: true,
          sampleGuidance: true,
          expectedEvidence: true,
          passCriteria: true,
          control: {
            select: {
              id: true,
              controlCode: true,
              processArea: true,
              controlObjective: true,
              isKeyControl: true,
            },
          },
        },
      },
    },
  });
  assertTenant(items, tenantId, "getWorkProgram");

  // Sort by control code then procedure, so the register reads like the library.
  return items.sort(
    (a, b) =>
      a.testProcedure.control.controlCode.localeCompare(
        b.testProcedure.control.controlCode,
      ) || a.testProcedure.name.localeCompare(b.testProcedure.name),
  );
}

export type WorkProgramRow = Awaited<ReturnType<typeof getWorkProgram>>[number];

/** People a work-program item can be assigned to: the engagement's audit team. */
export async function getWorkProgramAssignees(
  tenantId: string,
  engagementId: string,
) {
  const db = prismaForTenant(tenantId);
  const members = await db.auditTeamMember.findMany({
    where: { tenantId, engagementId },
    orderBy: { createdAt: "asc" },
    select: {
      tenantId: true,
      user: { select: { id: true, name: true, email: true } },
    },
  });
  assertTenant(members, tenantId, "getWorkProgramAssignees");
  return members.map((m) => ({
    id: m.user.id,
    name: m.user.name ?? m.user.email,
  }));
}

/** Active audit modules an observation raised from a test can be filed under. */
export async function getObservationModuleOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const modules = await db.auditModule.findMany({
    where: { tenantId, isActive: true },
    orderBy: { code: "asc" },
    select: { id: true, tenantId: true, code: true, name: true },
  });
  assertTenant(modules, tenantId, "getObservationModuleOptions");
  return modules.map((m) => ({ id: m.id, label: `${m.code} ${m.name}` }));
}

// ---- Analytics ------------------------------------------------------------------

/** Concluded test results for control effectiveness analytics. */
export async function getControlTestResults(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const rows = await db.workProgramItem.findMany({
    where: { tenantId, result: { not: null } },
    take: 20000,
    orderBy: { completedAt: "desc" },
    select: {
      tenantId: true,
      result: true,
      completedAt: true,
      updatedAt: true,
      testProcedure: {
        select: {
          control: {
            select: {
              id: true,
              controlCode: true,
              processArea: true,
              isKeyControl: true,
            },
          },
        },
      },
      engagement: {
        select: { branch: { select: { id: true, name: true } } },
      },
    },
  });
  assertTenant(rows, tenantId, "getControlTestResults");

  return rows.map((r) => ({
    controlId: r.testProcedure.control.id,
    controlCode: r.testProcedure.control.controlCode,
    processArea: r.testProcedure.control.processArea,
    isKeyControl: r.testProcedure.control.isKeyControl,
    branchId: r.engagement.branch?.id ?? null,
    branchName: r.engagement.branch?.name ?? null,
    result: r.result,
    testedAt: r.completedAt ?? r.updatedAt,
  }));
}
