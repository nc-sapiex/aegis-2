import "server-only";
import { prismaForTenant } from "./prisma";
import { hasPermission, type Role } from "@/lib/permissions";
import {
  isIssueStatus,
  ISSUE_SEVERITIES,
  type IssueStatus,
} from "@/lib/issue-state-machine";
import {
  ageInDays,
  ageingBucket,
  daysOverdue,
  effectiveDueDate,
  isMilestoneOverdue,
  isPlanOverdue,
  planCompletion,
  summariseBoard,
  summariseIssueClosure,
  type ActionPlanStatus,
  type AgeingBucket,
  type BoardSummary,
  type IssueClosureSummary,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";

/**
 * Issue & Action Management reads (SDD M12).
 *
 * Callers pass `session.user.tenantId`; every query names tenantId and every
 * returned row is checked against it (DAL step 4).
 */

const ISOLATION = "Data isolation violation detected";

function assertTenant(rows: { tenantId: string }[], tenantId: string) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) throw new Error(ISOLATION);
  }
}

export interface IssueBoardFilters {
  source?: string;
  severity?: string;
  status?: string;
  /** "overdue" | "open" | "all"; default "open". */
  view?: string;
}

export interface IssueBoardRow {
  id: string;
  issueCode: string | null;
  title: string;
  source: string;
  severity: string;
  status: IssueStatus;
  ownerName: string | null;
  dueDate: Date | null;
  overdueDays: number;
  bucket: AgeingBucket;
  ageDays: number;
  completionPct: number;
  closurePending: boolean;
}

export async function getIssueBoard(
  tenantId: string,
  filters: IssueBoardFilters,
  asOf: Date = new Date(),
): Promise<{ rows: IssueBoardRow[]; summary: BoardSummary }> {
  const db = prismaForTenant(tenantId);
  const issues = await db.issue.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      tenantId: true,
      issueCode: true,
      title: true,
      source: true,
      severity: true,
      status: true,
      dueDate: true,
      createdAt: true,
      closureRequestedById: true,
      owner: { select: { name: true } },
      actionPlans: {
        where: { tenantId },
        select: {
          status: true,
          milestones: {
            where: { tenantId },
            select: { weightPct: true, status: true, targetDate: true },
          },
        },
      },
    },
  });
  assertTenant(issues, tenantId);

  const normalised = issues.map((i) => ({
    ...i,
    status: (isIssueStatus(i.status) ? i.status : "OPEN") as IssueStatus,
  }));
  const summary = summariseBoard(normalised, asOf);

  const view = filters.view ?? "open";
  const rows: IssueBoardRow[] = normalised
    .map((i) => {
      const overdueDays =
        i.status === "CLOSED" || i.status === "ACCEPTED_RISK"
          ? 0
          : daysOverdue(i.dueDate, asOf);
      const closure = summariseIssueClosure(
        i.actionPlans.map((p) => ({
          status: p.status as ActionPlanStatus,
          milestones: p.milestones.map((m) => ({
            ...m,
            status: m.status as MilestoneStatus,
          })),
        })),
      );
      return {
        id: i.id,
        issueCode: i.issueCode,
        title: i.title,
        source: i.source,
        severity: i.severity,
        status: i.status,
        ownerName: i.owner?.name ?? null,
        dueDate: i.dueDate,
        overdueDays,
        bucket: ageingBucket(overdueDays),
        ageDays: ageInDays(i.createdAt, asOf),
        completionPct: closure.completionPct,
        closurePending: i.closureRequestedById !== null,
      };
    })
    .filter((r) => {
      const terminal = r.status === "CLOSED" || r.status === "ACCEPTED_RISK";
      if (view === "open" && terminal) return false;
      if (view === "overdue" && r.overdueDays === 0) return false;
      if (filters.source && r.source !== filters.source) return false;
      if (filters.severity && r.severity !== filters.severity) return false;
      if (filters.status && r.status !== filters.status) return false;
      return true;
    })
    .sort(
      (a, b) =>
        severityRank(a.severity) - severityRank(b.severity) ||
        b.overdueDays - a.overdueDays,
    );

  return { rows, summary };
}

function severityRank(severity: string): number {
  const i = (ISSUE_SEVERITIES as readonly string[]).indexOf(severity);
  return i === -1 ? ISSUE_SEVERITIES.length : i;
}

export interface IssueDetailMilestone {
  id: string;
  title: string;
  targetDate: Date;
  weightPct: number;
  status: MilestoneStatus;
  overdue: boolean;
  completedAt: Date | null;
}

export interface IssueDetailPlan {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: ActionPlanStatus;
  dueDate: Date;
  revisedDueDate: Date | null;
  effectiveDueDate: Date;
  overdue: boolean;
  completionPct: number;
  owner: { id: string; name: string } | null;
  dueDateRevisions: unknown;
  milestones: IssueDetailMilestone[];
}

export interface IssueDetail {
  id: string;
  issueCode: string | null;
  title: string;
  description: string;
  source: string;
  sourceReference: string | null;
  issueType: string;
  severity: string;
  rootCause: string | null;
  riskTheme: string | null;
  status: IssueStatus;
  dueDate: Date | null;
  overdueDays: number;
  createdAt: Date;
  owner: { id: string; name: string } | null;
  raisedBy: { id: string; name: string } | null;
  observation: { id: string; title: string } | null;
  closureRequestedById: string | null;
  closureRequestedAt: Date | null;
  closureRemarks: string | null;
  closedAt: Date | null;
  closedById: string | null;
  acceptanceReason: string | null;
  acceptedAt: Date | null;
  residualRiskAccepted: boolean;
  plans: IssueDetailPlan[];
  closure: IssueClosureSummary;
}

export async function getIssueDetail(
  tenantId: string,
  issueId: string,
  asOf: Date = new Date(),
): Promise<IssueDetail | null> {
  const db = prismaForTenant(tenantId);
  const issue = await db.issue.findFirst({
    where: { id: issueId, tenantId },
    include: {
      owner: { select: { id: true, name: true } },
      raisedBy: { select: { id: true, name: true } },
      observation: { select: { id: true, title: true, tenantId: true } },
      actionPlans: {
        where: { tenantId },
        orderBy: { createdAt: "asc" },
        include: {
          assignedTo: { select: { id: true, name: true } },
          milestones: {
            where: { tenantId },
            orderBy: [{ sortOrder: "asc" }, { targetDate: "asc" }],
          },
        },
      },
    },
  });
  if (!issue) return null;
  assertTenant([issue, ...issue.actionPlans], tenantId);
  if (issue.observation) assertTenant([issue.observation], tenantId);

  const status = (
    isIssueStatus(issue.status) ? issue.status : "OPEN"
  ) as IssueStatus;
  const plans: IssueDetailPlan[] = issue.actionPlans.map((p) => {
    const milestones = p.milestones.map((m) => ({
      id: m.id,
      title: m.title,
      targetDate: m.targetDate,
      weightPct: m.weightPct,
      status: m.status as MilestoneStatus,
      completedAt: m.completedAt,
      overdue: isMilestoneOverdue(
        {
          weightPct: m.weightPct,
          status: m.status as MilestoneStatus,
          targetDate: m.targetDate,
        },
        asOf,
      ),
    }));
    const planStatus = p.status as ActionPlanStatus;
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      priority: p.priority,
      status: planStatus,
      dueDate: p.dueDate,
      revisedDueDate: p.revisedDueDate,
      effectiveDueDate: effectiveDueDate(p),
      overdue: isPlanOverdue({ ...p, status: planStatus }, asOf),
      completionPct: planCompletion({ status: planStatus, milestones }),
      owner: p.assignedTo,
      dueDateRevisions: p.dueDateRevisions,
      milestones,
    };
  });

  return {
    id: issue.id,
    issueCode: issue.issueCode,
    title: issue.title,
    description: issue.description,
    source: issue.source,
    sourceReference: issue.sourceReference,
    issueType: issue.issueType,
    severity: issue.severity,
    rootCause: issue.rootCause,
    riskTheme: issue.riskTheme,
    status,
    dueDate: issue.dueDate,
    overdueDays:
      status === "CLOSED" || status === "ACCEPTED_RISK"
        ? 0
        : daysOverdue(issue.dueDate, asOf),
    createdAt: issue.createdAt,
    owner: issue.owner,
    raisedBy: issue.raisedBy,
    observation: issue.observation
      ? { id: issue.observation.id, title: issue.observation.title }
      : null,
    closureRequestedById: issue.closureRequestedById,
    closureRequestedAt: issue.closureRequestedAt,
    closureRemarks: issue.closureRemarks,
    closedAt: issue.closedAt,
    closedById: issue.closedById,
    acceptanceReason: issue.acceptanceReason,
    acceptedAt: issue.acceptedAt,
    residualRiskAccepted: issue.residualRiskAccepted,
    plans,
    closure: summariseIssueClosure(plans),
  };
}

/**
 * Users who may own an issue or action plan: active users of the tenant whose
 * roles grant issue:read, so the notification link opens for them.
 */
export async function getIssueOwnerCandidates(
  tenantId: string,
): Promise<{ id: string; name: string }[]> {
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, status: "ACTIVE" },
    orderBy: { name: "asc" },
    select: { id: true, name: true, roles: true, tenantId: true },
  });
  for (const u of users) {
    if (u.tenantId !== tenantId) throw new Error(ISOLATION);
  }
  return users
    .filter((u) => hasPermission(u.roles as Role[], "issue:read"))
    .map((u) => ({ id: u.id, name: u.name }));
}

/** The issue already promoted from an observation, if any. */
export async function getIssueForObservation(
  tenantId: string,
  observationId: string,
): Promise<{ id: string; issueCode: string | null } | null> {
  const issue = await prismaForTenant(tenantId).issue.findFirst({
    where: { tenantId, observationId },
    select: { id: true, issueCode: true, tenantId: true },
  });
  if (!issue) return null;
  if (issue.tenantId !== tenantId) throw new Error(ISOLATION);
  return { id: issue.id, issueCode: issue.issueCode };
}
