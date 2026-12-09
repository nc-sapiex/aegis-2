import "server-only";
import { prismaForTenant } from "./prisma";
import type { AuthSession as Session } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  parseChecklist,
  periodLabel,
  persistentExceptions,
  previousPeriod,
  summarizeEntries,
  type Checkpoint,
  type EntryStatus,
  type Period,
  type Periodicity,
} from "@/lib/concurrent-audit-engine";
import type { DedupCandidate } from "@/lib/concurrent-dedup-engine";

/**
 * Concurrent audit DAL (SDD M15, p.60).
 *
 * Every read follows the 5-step pattern in settings.ts: tenantId from the
 * session, prismaForTenant, explicit WHERE tenantId, and a step-4 assertion
 * that returned rows belong to the session's tenant.
 *
 * Data scope (SDD p.8): a concurrent auditor sees only the assignments made
 * to them. Holders of concurrent_audit:manage, and readers who do not
 * execute (CEO, ACB), see every assignment.
 */

function assertTenant(
  rows: { tenantId: string }[] | { tenantId: string } | null,
  tenantId: string,
) {
  const list = rows === null ? [] : Array.isArray(rows) ? rows : [rows];
  if (list.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

export function seesAllAssignments(session: Session): boolean {
  const roles = session.user.roles;
  return (
    hasPermission(roles, "concurrent_audit:manage") ||
    !hasPermission(roles, "concurrent_audit:execute")
  );
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function num(v: { toString(): string } | null): number | null {
  return v === null ? null : Number(v.toString());
}

// ─── Templates ──────────────────────────────────────────────────────────────

export interface TemplateView {
  id: string;
  scopeArea: string;
  name: string;
  description: string | null;
  isActive: boolean;
  checkpoints: Checkpoint[];
}

export async function listTemplates(
  session: Session,
  options: { activeOnly?: boolean } = {},
): Promise<TemplateView[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.concurrentAuditTemplate.findMany({
    where: { tenantId, ...(options.activeOnly ? { isActive: true } : {}) },
    orderBy: [{ scopeArea: "asc" }, { name: "asc" }],
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    scopeArea: r.scopeArea,
    name: r.name,
    description: r.description,
    isActive: r.isActive,
    checkpoints: parseChecklist(r.checklistItems),
  }));
}

export async function getTemplate(
  session: Session,
  templateId: string,
): Promise<TemplateView | null> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const r = await db.concurrentAuditTemplate.findFirst({
    where: { id: templateId, tenantId },
  });
  assertTenant(r, tenantId);
  if (!r) return null;
  return {
    id: r.id,
    scopeArea: r.scopeArea,
    name: r.name,
    description: r.description,
    isActive: r.isActive,
    checkpoints: parseChecklist(r.checklistItems),
  };
}

// ─── Assignments ────────────────────────────────────────────────────────────

export interface AssignmentView {
  id: string;
  auditorId: string;
  auditorName: string;
  firmName: string | null;
  firmRegistrationNo: string | null;
  branchId: string | null;
  entityLabel: string;
  hoFunction: string | null;
  periodicity: Periodicity;
  templateIds: string[];
  startDate: string;
  endDate: string | null;
  isActive: boolean;
}

const assignmentInclude = {
  auditor: { select: { name: true } },
  branch: { select: { code: true, name: true } },
} as const;

type AssignmentRow = {
  id: string;
  tenantId: string;
  auditorId: string;
  auditor: { name: string };
  firmName: string | null;
  firmRegistrationNo: string | null;
  branchId: string | null;
  branch: { code: string; name: string } | null;
  hoFunction: string | null;
  periodicity: Periodicity;
  templateIds: string[];
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
};

function entityLabel(row: {
  branch: { code: string; name: string } | null;
  hoFunction: string | null;
}): string {
  if (row.branch) return `${row.branch.code} · ${row.branch.name}`;
  return `HO · ${row.hoFunction ?? "Function"}`;
}

function toAssignmentView(r: AssignmentRow): AssignmentView {
  return {
    id: r.id,
    auditorId: r.auditorId,
    auditorName: r.auditor.name,
    firmName: r.firmName,
    firmRegistrationNo: r.firmRegistrationNo,
    branchId: r.branchId,
    entityLabel: entityLabel(r),
    hoFunction: r.hoFunction,
    periodicity: r.periodicity,
    templateIds: r.templateIds,
    startDate: iso(r.startDate),
    endDate: r.endDate ? iso(r.endDate) : null,
    isActive: r.isActive,
  };
}

export async function listAssignments(
  session: Session,
  options: { activeOnly?: boolean } = {},
): Promise<AssignmentView[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.concurrentAuditAssignment.findMany({
    where: {
      tenantId,
      ...(seesAllAssignments(session) ? {} : { auditorId: session.user.id }),
      ...(options.activeOnly ? { isActive: true } : {}),
    },
    include: assignmentInclude,
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
  assertTenant(rows, tenantId);
  return rows.map(toAssignmentView);
}

export async function getAssignment(
  session: Session,
  assignmentId: string,
): Promise<AssignmentView | null> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const r = await db.concurrentAuditAssignment.findFirst({
    where: {
      id: assignmentId,
      tenantId,
      ...(seesAllAssignments(session) ? {} : { auditorId: session.user.id }),
    },
    include: assignmentInclude,
  });
  assertTenant(r, tenantId);
  return r ? toAssignmentView(r) : null;
}

/** Users who can be assigned: active holders of the Concurrent Auditor role. */
export async function listConcurrentAuditors(session: Session) {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.user.findMany({
    where: { tenantId, status: "ACTIVE", roles: { has: "CONCURRENT_AUDITOR" } },
    select: { id: true, name: true, email: true, tenantId: true },
    orderBy: { name: "asc" },
  });
  assertTenant(
    rows.map((r) => ({ tenantId: r.tenantId ?? "" })),
    tenantId,
  );
  return rows.map(({ id, name, email }) => ({ id, name, email }));
}

export async function listBranchOptions(session: Session) {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.branch.findMany({
    where: { tenantId },
    select: { id: true, code: true, name: true, tenantId: true },
    orderBy: { code: "asc" },
  });
  assertTenant(rows, tenantId);
  return rows.map(({ id, code, name }) => ({ id, label: `${code} · ${name}` }));
}

// ─── Workbench ──────────────────────────────────────────────────────────────

export interface WorkbenchEntry {
  id: string;
  templateId: string;
  checkpointCode: string;
  status: EntryStatus;
  amount: number | null;
  remarks: string | null;
  escalatedAt: string | null;
  linkedObservationId: string | null;
  linkedObservationTitle: string | null;
}

export interface WorkbenchData {
  assignment: AssignmentView;
  period: Period;
  periodLabel: string;
  periodId: string | null;
  periodStatus: "OPEN" | "SUBMITTED";
  submittedAt: string | null;
  templates: TemplateView[];
  entries: WorkbenchEntry[];
}

export async function getWorkbench(
  session: Session,
  assignmentId: string,
  period: Period,
): Promise<WorkbenchData | null> {
  const assignment = await getAssignment(session, assignmentId);
  if (!assignment) return null;

  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);

  const templates = (await listTemplates(session)).filter((t) =>
    assignment.templateIds.includes(t.id),
  );

  const row = await db.concurrentAuditPeriod.findFirst({
    where: {
      tenantId,
      assignmentId,
      periodStart: new Date(`${period.start}T00:00:00Z`),
    },
    include: {
      entries: {
        where: { tenantId },
        include: {
          linkedObservation: { select: { title: true } },
          escalations: {
            where: { tenantId },
            select: { escalatedAt: true },
            orderBy: { escalatedAt: "asc" },
            take: 1,
          },
        },
      },
    },
  });
  assertTenant(row, tenantId);
  if (row) assertTenant(row.entries, tenantId);

  return {
    assignment,
    period,
    periodLabel: periodLabel(period, assignment.periodicity),
    periodId: row?.id ?? null,
    periodStatus: row?.status ?? "OPEN",
    submittedAt: row?.submittedAt?.toISOString() ?? null,
    templates,
    entries: (row?.entries ?? []).map((e) => ({
      id: e.id,
      templateId: e.templateId,
      checkpointCode: e.checkpointCode,
      status: e.status,
      amount: num(e.amountInvolved),
      remarks: e.remarks,
      escalatedAt: e.escalations[0]?.escalatedAt.toISOString() ?? null,
      linkedObservationId: e.linkedObservationId,
      linkedObservationTitle: e.linkedObservation?.title ?? null,
    })),
  };
}

/** Open RBIA observations of a branch: the de-duplication candidates. */
export async function listDedupCandidates(
  tenantId: string,
  branchId: string,
): Promise<DedupCandidate[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.observation.findMany({
    where: {
      tenantId,
      branchId,
      status: { not: "CLOSED" },
      // RBIA observations: raised outside an engagement, or in an RBIA one
      // (auditType defaults to RBIA). Concurrent, IS and statutory findings
      // are not de-duplication targets.
      OR: [
        { engagementId: null },
        { engagement: { auditType: "RBIA" } },
        { engagement: { auditType: null } },
      ],
    },
    select: {
      id: true,
      tenantId: true,
      branchId: true,
      status: true,
      title: true,
      description: true,
      riskCategory: true,
      amountInvolved: true,
      auditArea: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    status: r.status,
    title: r.title,
    description: r.description,
    auditAreaName: r.auditArea?.name ?? null,
    riskCategory: r.riskCategory,
    amount: num(r.amountInvolved),
  }));
}

// ─── Serious irregularities ─────────────────────────────────────────────────

export interface EscalationView {
  id: string;
  escalatedAt: string;
  entityLabel: string;
  scopeArea: string;
  checkpointCode: string;
  checkpointText: string;
  remarks: string | null;
  amount: number | null;
  assignmentId: string;
  periodStart: string;
}

export async function listEscalations(
  session: Session,
  options: { limit?: number } = {},
): Promise<EscalationView[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.concurrentAuditEscalation.findMany({
    where: {
      tenantId,
      ...(seesAllAssignments(session)
        ? {}
        : {
            entry: { period: { assignment: { auditorId: session.user.id } } },
          }),
    },
    include: {
      entry: {
        include: {
          period: {
            include: { assignment: { include: assignmentInclude } },
          },
        },
      },
    },
    orderBy: { escalatedAt: "desc" },
    take: options.limit ?? 20,
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    escalatedAt: r.escalatedAt.toISOString(),
    entityLabel: entityLabel(r.entry.period.assignment),
    scopeArea: r.entry.scopeArea,
    checkpointCode: r.entry.checkpointCode,
    checkpointText: r.entry.checkpointText,
    remarks: r.entry.remarks,
    amount: num(r.entry.amountInvolved),
    assignmentId: r.entry.period.assignmentId,
    periodStart: iso(r.entry.period.periodStart),
  }));
}

// ─── Monthly report ─────────────────────────────────────────────────────────

export interface MonthlyReportRow {
  entityKey: string;
  entityLabel: string;
  checked: number;
  satisfactory: number;
  exceptions: number;
  serious: number;
  amountInvolved: number;
  linkedToRbia: number;
  byArea: { scopeArea: string; exceptions: number; serious: number }[];
  /** Checkpoints excepted this month and the two before (SDD p.60). */
  persistent: string[];
}

/**
 * Per-branch summary for the calendar month starting `monthStart`. A weekly
 * period counts toward the month its start date falls in.
 */
export async function getMonthlyReport(
  session: Session,
  month: Period,
): Promise<MonthlyReportRow[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const m1 = previousPeriod(month, "MONTHLY");
  const m2 = previousPeriod(m1, "MONTHLY");

  const entries = await db.concurrentAuditEntry.findMany({
    where: {
      tenantId,
      period: {
        tenantId,
        periodStart: {
          gte: new Date(`${m2.start}T00:00:00Z`),
          lte: new Date(`${month.end}T00:00:00Z`),
        },
        assignment: seesAllAssignments(session)
          ? { tenantId }
          : { tenantId, auditorId: session.user.id },
      },
    },
    select: {
      tenantId: true,
      scopeArea: true,
      checkpointCode: true,
      status: true,
      amountInvolved: true,
      linkedObservationId: true,
      period: {
        select: {
          periodStart: true,
          assignment: {
            select: {
              id: true,
              branchId: true,
              hoFunction: true,
              branch: { select: { code: true, name: true } },
            },
          },
        },
      },
    },
  });
  assertTenant(entries, tenantId);

  const keyOf = (a: { id: string; branchId: string | null }) =>
    a.branchId ?? `ho:${a.id}`;
  const monthOf = (d: Date) => iso(d).slice(0, 7);
  const thisMonth = month.start.slice(0, 7);

  const current = entries.filter(
    (e) => monthOf(e.period.periodStart) === thisMonth,
  );
  const summary = summarizeEntries(
    current.map((e) => ({
      entityKey: keyOf(e.period.assignment),
      entityLabel: entityLabel(e.period.assignment),
      scopeArea: e.scopeArea,
      status: e.status,
      amount: num(e.amountInvolved),
      linkedToRbia: e.linkedObservationId !== null,
    })),
  );

  // Persistence: per entity, exception keys per month over three months.
  const perEntity = new Map<string, Map<string, Set<string>>>();
  for (const e of entries) {
    if (e.status === "SATISFACTORY") continue;
    const ek = keyOf(e.period.assignment);
    const months = perEntity.get(ek) ?? new Map<string, Set<string>>();
    const mk = monthOf(e.period.periodStart);
    const keys = months.get(mk) ?? new Set<string>();
    keys.add(e.checkpointCode);
    months.set(mk, keys);
    perEntity.set(ek, months);
  }

  return summary.map((s) => {
    const months = perEntity.get(s.entityKey) ?? new Map();
    const periods = [m2, m1, month].map((p) => ({
      start: p.start,
      exceptionKeys: [...(months.get(p.start.slice(0, 7)) ?? [])],
    }));
    return { ...s, persistent: persistentExceptions(periods, 3) };
  });
}
