import "server-only";
import { prismaForTenant } from "./prisma";
import {
  scoreApplication,
  isDrillOverdue,
  nextIsAuditDue,
  type ApplicationRiskResult,
} from "@/lib/is-risk-engine";
import {
  buildGapAnalysis,
  isException,
  parseItems,
  summarize,
  type ChecklistItem,
  type ChecklistSummary,
  type GapAnalysis,
} from "@/lib/is-checklist-engine";

/**
 * M18 EDP / IS audit reads (SDD p.63). Every function takes the session's
 * tenantId, filters on it, and asserts each returned row belongs to it
 * (DAL step 4).
 */

function assertTenant(rows: Array<{ tenantId: string }>, tenantId: string) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
}

/** Audit type stored on AuditEngagement for IS / EDP engagements. */
export const IS_ENGAGEMENT_TYPE = "IS_EDP";

// ─── Application inventory ──────────────────────────────────────────────────

export interface ApplicationRow {
  id: string;
  appName: string;
  appType: string;
  vendor: string | null;
  version: string | null;
  hostingType: string;
  criticality: string;
  dataClassification: string | null;
  internetFacing: boolean;
  visitorialRights: boolean;
  slaRef: string | null;
  description: string | null;
  isActive: boolean;
  lastIsAuditDate: Date | null;
  lastDrTestDate: Date | null;
  nextIsAuditDue: Date | null;
  openExceptions: number;
  risk: ApplicationRiskResult;
}

export async function listApplications(
  tenantId: string,
): Promise<ApplicationRow[]> {
  const db = prismaForTenant(tenantId);
  const [apps, checklists] = await Promise.all([
    db.applicationInventory.findMany({
      where: { tenantId },
      orderBy: { appName: "asc" },
    }),
    db.isAuditChecklist.findMany({
      where: { tenantId, applicationId: { not: null } },
      select: { tenantId: true, applicationId: true, items: true },
    }),
  ]);
  assertTenant(apps, tenantId);
  assertTenant(checklists, tenantId);

  const openByApp = new Map<string, number>();
  for (const cl of checklists) {
    if (!cl.applicationId) continue;
    const open = parseItems(cl.items).filter((i) =>
      isException(i.response),
    ).length;
    openByApp.set(
      cl.applicationId,
      (openByApp.get(cl.applicationId) ?? 0) + open,
    );
  }

  const asOf = new Date();
  return apps
    .map((app) => {
      const openExceptions = openByApp.get(app.id) ?? 0;
      return {
        id: app.id,
        appName: app.appName,
        appType: app.appType,
        vendor: app.vendor,
        version: app.version,
        hostingType: app.hostingType,
        criticality: app.criticality,
        dataClassification: app.dataClassification,
        internetFacing: app.internetFacing,
        visitorialRights: app.visitorialRights,
        slaRef: app.slaRef,
        description: app.description,
        isActive: app.isActive,
        lastIsAuditDate: app.lastIsAuditDate,
        lastDrTestDate: app.lastDrTestDate,
        nextIsAuditDue: nextIsAuditDue(app.criticality, app.lastIsAuditDate),
        openExceptions,
        risk: scoreApplication({
          criticality: app.criticality,
          dataClassification: app.dataClassification,
          hostingType: app.hostingType,
          internetFacing: app.internetFacing,
          hasVendor: !!app.vendor,
          visitorialRights: app.visitorialRights,
          lastIsAuditDate: app.lastIsAuditDate,
          lastDrTestDate: app.lastDrTestDate,
          openExceptions,
          asOf,
        }),
      };
    })
    .sort((a, b) => b.risk.score - a.risk.score);
}

export interface ApplicationOption {
  id: string;
  appName: string;
  criticality: string;
}

export async function listApplicationOptions(
  tenantId: string,
): Promise<ApplicationOption[]> {
  const rows = await prismaForTenant(tenantId).applicationInventory.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, tenantId: true, appName: true, criticality: true },
    orderBy: { appName: "asc" },
  });
  assertTenant(rows, tenantId);
  return rows.map(({ id, appName, criticality }) => ({
    id,
    appName,
    criticality,
  }));
}

// ─── Vendor risk ────────────────────────────────────────────────────────────

export interface VendorAssessmentRow {
  id: string;
  vendorName: string;
  applicationId: string | null;
  applicationName: string | null;
  contractStart: Date | null;
  contractEnd: Date | null;
  slaCompliance: number | null;
  rightToAudit: boolean | null;
  dataLocalised: boolean | null;
  exitPlan: boolean | null;
  bcpTested: boolean | null;
  securityCertified: boolean | null;
  subcontracting: boolean | null;
  riskScore: number | null;
  riskRating: string | null;
  lastAssessmentDate: Date | null;
  nextReviewDate: Date | null;
  findings: string | null;
  mitigations: string | null;
}

export async function listVendorAssessments(
  tenantId: string,
): Promise<VendorAssessmentRow[]> {
  const rows = await prismaForTenant(tenantId).vendorRiskAssessment.findMany({
    where: { tenantId },
    include: { application: { select: { appName: true } } },
    orderBy: [{ riskScore: "desc" }, { vendorName: "asc" }],
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    vendorName: r.vendorName,
    applicationId: r.applicationId,
    applicationName: r.application?.appName ?? null,
    contractStart: r.contractStart,
    contractEnd: r.contractEnd,
    slaCompliance: r.slaCompliance === null ? null : Number(r.slaCompliance),
    rightToAudit: r.rightToAudit,
    dataLocalised: r.dataLocalised,
    exitPlan: r.exitPlan,
    bcpTested: r.bcpTested,
    securityCertified: r.securityCertified,
    subcontracting: r.subcontracting,
    riskScore: r.riskScore,
    riskRating: r.riskRating,
    lastAssessmentDate: r.lastAssessmentDate,
    nextReviewDate: r.nextReviewDate,
    findings: r.findings,
    mitigations: r.mitigations,
  }));
}

// ─── Engagements and checklists ─────────────────────────────────────────────

export interface ChecklistListRow {
  id: string;
  checklistName: string;
  category: string;
  templateCode: string | null;
  applicationName: string | null;
  overallRating: string | null;
  completedAt: Date | null;
  summary: ChecklistSummary;
}

export interface IsEngagementRow {
  id: string;
  auditNumber: string | null;
  status: string;
  branchName: string | null;
  scheduledStartDate: Date | null;
  periodFrom: Date | null;
  periodTo: Date | null;
  checklists: ChecklistListRow[];
}

export async function listIsEngagements(
  tenantId: string,
): Promise<IsEngagementRow[]> {
  const rows = await prismaForTenant(tenantId).auditEngagement.findMany({
    where: { tenantId, auditType: IS_ENGAGEMENT_TYPE },
    include: {
      branch: { select: { name: true } },
      isAuditChecklists: {
        include: { application: { select: { appName: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ scheduledStartDate: "desc" }, { createdAt: "desc" }],
  });
  assertTenant(rows, tenantId);
  for (const row of rows) assertTenant(row.isAuditChecklists, tenantId);

  return rows.map((e) => ({
    id: e.id,
    auditNumber: e.auditNumber,
    status: e.status,
    branchName: e.branch?.name ?? null,
    scheduledStartDate: e.scheduledStartDate,
    periodFrom: e.periodFrom,
    periodTo: e.periodTo,
    checklists: e.isAuditChecklists.map((cl) => ({
      id: cl.id,
      checklistName: cl.checklistName,
      category: cl.category,
      templateCode: cl.templateCode,
      applicationName: cl.application?.appName ?? null,
      overallRating: cl.overallRating,
      completedAt: cl.completedAt,
      summary: summarize(parseItems(cl.items)),
    })),
  }));
}

export interface ChecklistDetail {
  id: string;
  checklistName: string;
  category: string;
  templateCode: string | null;
  templateVersion: string | null;
  overallRating: string | null;
  completedAt: Date | null;
  engagement: {
    id: string;
    auditNumber: string | null;
    branchName: string | null;
  } | null;
  application: { id: string; appName: string } | null;
  items: ChecklistItem[];
  summary: ChecklistSummary;
}

export async function getChecklist(
  tenantId: string,
  checklistId: string,
): Promise<ChecklistDetail | null> {
  const row = await prismaForTenant(tenantId).isAuditChecklist.findFirst({
    where: { id: checklistId, tenantId },
    include: {
      application: { select: { id: true, appName: true } },
      engagement: {
        select: {
          id: true,
          auditNumber: true,
          branch: { select: { name: true } },
        },
      },
    },
  });
  if (!row) return null;
  if (row.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  const items = parseItems(row.items);
  return {
    id: row.id,
    checklistName: row.checklistName,
    category: row.category,
    templateCode: row.templateCode,
    templateVersion: row.templateVersion,
    overallRating: row.overallRating,
    completedAt: row.completedAt,
    engagement: row.engagement
      ? {
          id: row.engagement.id,
          auditNumber: row.engagement.auditNumber,
          branchName: row.engagement.branch?.name ?? null,
        }
      : null,
    application: row.application,
    items,
    summary: summarize(items),
  };
}

// ─── DR drills ──────────────────────────────────────────────────────────────

export interface DrDrillRow {
  id: string;
  applicationId: string;
  applicationName: string;
  drillType: string;
  scope: string | null;
  status: string;
  plannedDate: Date;
  conductedDate: Date | null;
  rtoTargetMinutes: number;
  rpoTargetMinutes: number;
  rtoAchievedMinutes: number | null;
  rpoAchievedMinutes: number | null;
  outcome: string | null;
  issues: string | null;
  overdue: boolean;
}

export async function listDrDrills(tenantId: string): Promise<DrDrillRow[]> {
  const rows = await prismaForTenant(tenantId).isDrDrill.findMany({
    where: { tenantId },
    include: { application: { select: { appName: true } } },
    orderBy: { plannedDate: "desc" },
  });
  assertTenant(rows, tenantId);
  const asOf = new Date();
  return rows.map((d) => ({
    id: d.id,
    applicationId: d.applicationId,
    applicationName: d.application.appName,
    drillType: d.drillType,
    scope: d.scope,
    status: d.status,
    plannedDate: d.plannedDate,
    conductedDate: d.conductedDate,
    rtoTargetMinutes: d.rtoTargetMinutes,
    rpoTargetMinutes: d.rpoTargetMinutes,
    rtoAchievedMinutes: d.rtoAchievedMinutes,
    rpoAchievedMinutes: d.rpoAchievedMinutes,
    outcome: d.outcome,
    issues: d.issues,
    overdue: isDrillOverdue(d, asOf),
  }));
}

// ─── Gap analysis ───────────────────────────────────────────────────────────

export interface ExceptionRow {
  checklistId: string;
  checklistName: string;
  category: string;
  applicationName: string | null;
  engagementNumber: string | null;
  code: string;
  question: string;
  riskLevel: string;
  response: string;
  remarks: string | null;
  observationId: string | null;
}

export interface GapAnalysisView extends GapAnalysis {
  exceptions: ExceptionRow[];
}

const RISK_ORDER: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export async function getGapAnalysis(
  tenantId: string,
): Promise<GapAnalysisView> {
  const rows = await prismaForTenant(tenantId).isAuditChecklist.findMany({
    where: { tenantId },
    include: {
      application: { select: { appName: true } },
      engagement: { select: { auditNumber: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  assertTenant(rows, tenantId);

  const parsed = rows.map((r) => ({ row: r, items: parseItems(r.items) }));
  const gap = buildGapAnalysis(
    parsed.map(({ row, items }) => ({
      category: row.category,
      applicationId: row.applicationId,
      applicationName: row.application?.appName ?? null,
      items,
    })),
  );

  const exceptions: ExceptionRow[] = parsed
    .flatMap(({ row, items }) =>
      items
        .filter((i) => isException(i.response))
        .map((i) => ({
          checklistId: row.id,
          checklistName: row.checklistName,
          category: row.category,
          applicationName: row.application?.appName ?? null,
          engagementNumber: row.engagement?.auditNumber ?? null,
          code: i.code,
          question: i.question,
          riskLevel: i.riskLevel,
          response: i.response as string,
          remarks: i.remarks,
          observationId: i.observationId,
        })),
    )
    .sort(
      (a, b) =>
        (RISK_ORDER[a.riskLevel] ?? 9) - (RISK_ORDER[b.riskLevel] ?? 9) ||
        a.code.localeCompare(b.code),
    );

  return { ...gap, exceptions };
}
