import "server-only";
import { prismaForTenant } from "./prisma";
import { criterionOrder, groupTitles } from "@/lib/qa-framework";
import {
  buildGapList,
  isQaRating,
  summariseCycle,
  type QaActionStatus,
  type QaCycleSummary,
  type QaGap,
  type QaRating,
} from "@/lib/qa-assessment-engine";
import {
  fiscalYearPeriod,
  plannedEndFor,
  type KpiInputs,
} from "@/lib/ia-kpi-engine";
import { Role } from "@/generated/prisma/enums";
import { hasPermission } from "@/lib/permissions";

/** Roles granted qa_assessment:read (derived, so it follows permissions.ts). */
export const QA_READER_ROLES: Role[] = Object.values(Role).filter((role) =>
  hasPermission([role], "qa_assessment:read"),
);

/**
 * Quality management DAL (SDD M13). Every read is tenant-scoped twice
 * (prismaForTenant + explicit where tenantId) and every returned row is
 * checked against the caller's tenant (step 4 of the DAL pattern).
 *
 * tenantId is always session.user.tenantId, passed by a guarded page,
 * route or action.
 */

function assertTenant(rows: { tenantId: string }[], tenantId: string): void {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      console.error("CRITICAL: Tenant ID mismatch in quality DAL", {
        expected: tenantId,
        received: row.tenantId,
      });
      throw new Error("Data isolation violation detected");
    }
  }
}

async function userNames(
  tenantId: string,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, name: true, tenantId: true },
  });
  assertTenant(users as { tenantId: string }[], tenantId);
  return new Map(users.map((u) => [u.id, u.name]));
}

// ─── Cycles ──────────────────────────────────────────────────────────────────

export interface QaCycleListRow {
  id: string;
  kind: "INTERNAL_ANNUAL" | "EXTERNAL_PERIODIC";
  fiscalYear: number;
  title: string;
  status: "IN_PROGRESS" | "COMPLETED";
  overallRating: string | null;
  externalAssessor: string | null;
  completedAt: Date | null;
  criteria: number;
  rated: number;
  gaps: number;
  openActions: number;
}

export async function listQaCycles(
  tenantId: string,
): Promise<QaCycleListRow[]> {
  const db = prismaForTenant(tenantId);
  const cycles = await db.qaAssessmentCycle.findMany({
    where: { tenantId },
    orderBy: [{ fiscalYear: "desc" }, { kind: "asc" }],
    select: {
      id: true,
      tenantId: true,
      kind: true,
      fiscalYear: true,
      title: true,
      status: true,
      overallRating: true,
      externalAssessor: true,
      completedAt: true,
      assessments: {
        where: { tenantId },
        select: { response: true, gapIdentified: true },
      },
      improvementActions: {
        where: { tenantId, status: { in: ["OPEN", "IN_PROGRESS"] } },
        select: { id: true },
      },
    },
  });
  assertTenant(cycles, tenantId);
  return cycles.map((c) => ({
    id: c.id,
    kind: c.kind,
    fiscalYear: c.fiscalYear,
    title: c.title,
    status: c.status,
    overallRating: c.overallRating,
    externalAssessor: c.externalAssessor,
    completedAt: c.completedAt,
    criteria: c.assessments.length,
    rated: c.assessments.filter((a) => a.response !== null).length,
    gaps: c.assessments.filter((a) => a.gapIdentified).length,
    openActions: c.improvementActions.length,
  }));
}

export interface QaActionRow {
  id: string;
  cycleId: string;
  cycleTitle: string;
  assessmentId: string | null;
  criterionCode: string | null;
  title: string;
  description: string | null;
  ownerId: string;
  ownerName: string;
  targetDate: Date;
  status: QaActionStatus;
  completedAt: Date | null;
  closureNote: string | null;
}

export interface QaCriterionRow {
  id: string;
  criterionCode: string;
  groupCode: string;
  groupTitle: string;
  text: string;
  rating: QaRating | null;
  evidence: string | null;
  remarks: string | null;
  ratedByName: string | null;
  ratedAt: Date | null;
}

export interface QaCycleDetail {
  id: string;
  kind: "INTERNAL_ANNUAL" | "EXTERNAL_PERIODIC";
  fiscalYear: number;
  title: string;
  frameworkVersion: string;
  status: "IN_PROGRESS" | "COMPLETED";
  externalAssessor: string | null;
  overallRating: string | null;
  summaryText: string | null;
  completedAt: Date | null;
  completedByName: string | null;
  criteria: QaCriterionRow[];
  summary: QaCycleSummary;
  gaps: QaGap[];
  actions: QaActionRow[];
}

/** One cycle with its criteria in framework order, gaps and actions; null if absent. */
export async function getQaCycleDetail(
  tenantId: string,
  cycleId: string,
  asOf: Date,
): Promise<QaCycleDetail | null> {
  const db = prismaForTenant(tenantId);
  const cycle = await db.qaAssessmentCycle.findFirst({
    where: { id: cycleId, tenantId },
    include: {
      assessments: { where: { tenantId } },
      improvementActions: {
        where: { tenantId },
        orderBy: { targetDate: "asc" },
      },
    },
  });
  if (!cycle) return null;
  assertTenant([cycle], tenantId);
  assertTenant(cycle.assessments, tenantId);
  assertTenant(cycle.improvementActions, tenantId);

  const order = criterionOrder();
  const titles = groupTitles();
  const assessments = [...cycle.assessments].sort(
    (a, b) =>
      (order.get(a.criterionCode ?? "") ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.criterionCode ?? "") ?? Number.MAX_SAFE_INTEGER) ||
      (a.criterionCode ?? "").localeCompare(b.criterionCode ?? ""),
  );
  const names = await userNames(tenantId, [
    cycle.completedById,
    ...assessments.map((a) => a.ratedById),
    ...cycle.improvementActions.map((a) => a.ownerId),
  ]);

  const criteria: QaCriterionRow[] = assessments.map((a) => ({
    id: a.id,
    criterionCode: a.criterionCode ?? a.iiaStandard,
    groupCode: a.iiaStandard,
    groupTitle: titles.get(a.iiaStandard) ?? a.iiaStandard,
    text: a.question,
    rating: isQaRating(a.response) ? a.response : null,
    evidence: a.evidence,
    remarks: a.remarks,
    ratedByName: a.ratedById ? (names.get(a.ratedById) ?? null) : null,
    ratedAt: a.ratedAt,
  }));
  const codeById = new Map(criteria.map((c) => [c.id, c.criterionCode]));

  const actions: QaActionRow[] = cycle.improvementActions.map((a) => ({
    id: a.id,
    cycleId: cycle.id,
    cycleTitle: cycle.title,
    assessmentId: a.assessmentId,
    criterionCode: a.assessmentId
      ? (codeById.get(a.assessmentId) ?? null)
      : null,
    title: a.title,
    description: a.description,
    ownerId: a.ownerId,
    ownerName: names.get(a.ownerId) ?? "Unknown user",
    targetDate: a.targetDate,
    status: a.status,
    completedAt: a.completedAt,
    closureNote: a.closureNote,
  }));

  const summary = summariseCycle(
    criteria.map((c) => ({ groupCode: c.groupCode, rating: c.rating })),
  );
  const gaps = buildGapList(
    criteria.map((c) => ({
      assessmentId: c.id,
      criterionCode: c.criterionCode,
      groupCode: c.groupCode,
      rating: c.rating,
      actions: actions
        .filter((a) => a.assessmentId === c.id)
        .map((a) => ({ status: a.status, targetDate: a.targetDate })),
    })),
    asOf,
  );

  return {
    id: cycle.id,
    kind: cycle.kind,
    fiscalYear: cycle.fiscalYear,
    title: cycle.title,
    frameworkVersion: cycle.frameworkVersion,
    status: cycle.status,
    externalAssessor: cycle.externalAssessor,
    overallRating: cycle.overallRating,
    summaryText: cycle.summary,
    completedAt: cycle.completedAt,
    completedByName: cycle.completedById
      ? (names.get(cycle.completedById) ?? null)
      : null,
    criteria,
    summary,
    gaps,
    actions,
  };
}

/** Improvement actions across all cycles, open ones first by target date. */
export async function listQaActions(tenantId: string): Promise<QaActionRow[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.qaImprovementAction.findMany({
    where: { tenantId },
    orderBy: [{ targetDate: "asc" }],
    include: {
      cycle: { select: { title: true, tenantId: true } },
      assessment: { select: { criterionCode: true, tenantId: true } },
    },
  });
  assertTenant(rows, tenantId);
  const names = await userNames(
    tenantId,
    rows.map((r) => r.ownerId),
  );
  const rank = (s: QaActionStatus) =>
    s === "OPEN" || s === "IN_PROGRESS" ? 0 : 1;
  return rows
    .map((r) => ({
      id: r.id,
      cycleId: r.cycleId,
      cycleTitle: r.cycle.title,
      assessmentId: r.assessmentId,
      criterionCode: r.assessment?.criterionCode ?? null,
      title: r.title,
      description: r.description,
      ownerId: r.ownerId,
      ownerName: names.get(r.ownerId) ?? "Unknown user",
      targetDate: r.targetDate,
      status: r.status,
      completedAt: r.completedAt,
      closureNote: r.closureNote,
    }))
    .sort((a, b) => rank(a.status) - rank(b.status));
}

/**
 * Active users who can own an improvement action: holders of
 * qa_assessment:read, the only users who can open /quality and update it.
 */
export async function listActionOwnerCandidates(
  tenantId: string,
): Promise<{ id: string; name: string }[]> {
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, status: "ACTIVE", roles: { hasSome: QA_READER_ROLES } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, tenantId: true },
  });
  assertTenant(users as { tenantId: string }[], tenantId);
  return users.map((u) => ({ id: u.id, name: u.name }));
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

/** Roles counted as available fieldwork auditors for utilisation. */
export const UTILISATION_ROLES: Role[] = [
  "AUDITOR",
  "LEAD_AUDITOR",
  "FIELD_AUDITOR",
  "IS_AUDITOR",
];

/**
 * Load the values the IA KPI engine needs for one fiscal year. The engine
 * does the arithmetic; this only selects rows.
 */
export async function loadIaKpiInputs(
  tenantId: string,
  fiscalYear: number,
  asOf: Date,
): Promise<KpiInputs> {
  const db = prismaForTenant(tenantId);
  const period = fiscalYearPeriod(fiscalYear);
  const start = period.from;
  // End of 31 Mar (UTC), so a timestamp on the last day is inside the year.
  const end = new Date(period.to.getTime() + 86_400_000 - 1);

  const [engagements, complianceItems, observations, auditors] =
    await Promise.all([
      db.auditEngagement.findMany({
        where: { tenantId, auditPlan: { tenantId, year: fiscalYear } },
        select: {
          tenantId: true,
          status: true,
          completionDate: true,
          auditPlan: { select: { year: true, quarter: true, endDate: true } },
          actualStartDate: true,
          actualEndDate: true,
          reportIssuedAt: true,
        },
      }),
      db.complianceItem.findMany({
        where: { tenantId, dueDate: { gte: start, lte: end } },
        select: {
          tenantId: true,
          dueDate: true,
          closedAt: true,
          observation: { select: { severity: true } },
        },
      }),
      db.observation.findMany({
        where: { tenantId, createdAt: { gte: start, lte: end } },
        select: { tenantId: true, status: true, repeatOfId: true },
      }),
      db.user.findMany({
        where: {
          tenantId,
          status: "ACTIVE",
          roles: { hasSome: UTILISATION_ROLES },
        },
        select: { id: true, tenantId: true },
      }),
    ]);
  assertTenant(engagements, tenantId);
  assertTenant(complianceItems, tenantId);
  assertTenant(observations, tenantId);
  assertTenant(auditors as { tenantId: string }[], tenantId);

  const auditorIds = auditors.map((a) => a.id);
  const teamRows =
    auditorIds.length === 0
      ? []
      : await db.auditTeamMember.findMany({
          where: {
            tenantId,
            userId: { in: auditorIds },
            engagement: {
              tenantId,
              actualStartDate: { not: null, lte: end },
              OR: [{ actualEndDate: null }, { actualEndDate: { gte: start } }],
            },
          },
          select: {
            tenantId: true,
            userId: true,
            engagement: {
              select: { actualStartDate: true, actualEndDate: true },
            },
          },
        });
  assertTenant(teamRows, tenantId);

  return {
    period,
    asOf,
    engagements: engagements.map((e) => ({
      status: e.status,
      plannedEnd: plannedEndFor({
        completionDate: e.completionDate,
        plan: e.auditPlan,
      }),
      actualStart: e.actualStartDate,
      actualEnd: e.actualEndDate,
      reportIssuedAt: e.reportIssuedAt,
    })),
    complianceItems: complianceItems.map((c) => ({
      dueDate: c.dueDate,
      closedAt: c.closedAt,
      severity: c.observation?.severity ?? null,
    })),
    observations: observations.map((o) => ({
      status: o.status,
      isRepeat: o.repeatOfId !== null,
    })),
    auditorCount: auditors.length,
    assignments: teamRows.map((t) => ({
      userId: t.userId,
      start: t.engagement.actualStartDate,
      end: t.engagement.actualEndDate,
    })),
  };
}
