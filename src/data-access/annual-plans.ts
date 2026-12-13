import "server-only";
import { prismaForTenant } from "./prisma";
import { lockAnnualAuditPlan } from "./row-locks";
import type { Prisma } from "@/generated/prisma/client";
import type { AnnualPlanStatus } from "@/generated/prisma/enums";
import type { AuthSession as Session } from "@/lib/auth";
import {
  buildSnapshotRows,
  countsTowardPlan,
  parseAnnualPlanSnapshot,
  type AnnualPlanSnapshotRow,
} from "@/lib/annual-plan-snapshot";

/**
 * Data Access Layer for AnnualAuditPlan (SDD M1 plan approval).
 *
 * Follows the canonical DAL 5-step pattern:
 * 1. Accept session object (tenantId source)
 * 2. Use prismaForTenant() for isolation
 * 3. Add explicit WHERE tenantId (belt-and-suspenders)
 * 4. Runtime assertion on the way out
 * 5. Return typed data
 *
 * Writes live in src/actions/audit-plans/*-annual-plan.ts, inside
 * withAuditedMutation (AnnualAuditPlan carries the audit trigger).
 *
 * SECURITY: tenantId MUST come from session only, never from URL/body/query.
 */

// ─── Shared query shapes (also used inside action transactions) ─────────────

/** What the snapshot builder reads from each engagement. */
export const PLAN_ENGAGEMENT_SELECT = {
  id: true,
  status: true,
  auditType: true,
  scheduledStartDate: true,
  completionDate: true,
  auditPlan: { select: { quarter: true } },
  branch: {
    select: {
      code: true,
      name: true,
      ramScore: true,
      ramRating: true,
      auditFrequency: true,
    },
  },
} satisfies Prisma.AuditEngagementSelect;

/** Engagements in the quarter rows of one annual plan version. */
export function planEngagementsWhere(
  tenantId: string,
  annualPlanId: string,
): Prisma.AuditEngagementWhereInput {
  return { tenantId, auditPlan: { tenantId, annualPlanId } };
}

// ─── Types ──────────────────────────────────────────────────────────────────

export type PersonRef = { id: string; name: string } | null;

export type AnnualPlanVersionView = {
  id: string;
  fiscalYear: number;
  version: number;
  status: AnnualPlanStatus;
  createdBy: PersonRef;
  createdAt: Date;
  submittedBy: PersonRef;
  submittedAt: Date | null;
  approvedBy: PersonRef;
  approvedAt: Date | null;
  boardResolutionRef: string | null;
  boardApprovedAt: Date | null;
  returnReason: string | null;
  hasSnapshot: boolean;
};

export type AnnualPlanYearView = {
  fiscalYear: number;
  /** The latest version: the one any action applies to. */
  current: AnnualPlanVersionView & { engagementCount: number };
  /** Every version, newest first (includes current). */
  versions: AnnualPlanVersionView[];
};

export type AnnualPlanExport = {
  fiscalYear: number;
  version: number;
  status: AnnualPlanStatus;
  boardResolutionRef: string | null;
  boardApprovedAt: Date | null;
  /** True when rows come from the frozen snapshot; false for a live draft. */
  fromSnapshot: boolean;
  rows: AnnualPlanSnapshotRow[];
};

function assertTenant(rows: { tenantId: string }[], tenantId: string) {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

// ─── getAnnualPlanYears ─────────────────────────────────────────────────────

/**
 * Every fiscal year that has an annual plan, newest year first, with its
 * version history and the engagement count of the current version.
 */
export async function getAnnualPlanYears(
  session: Session,
): Promise<AnnualPlanYearView[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);

  const plans = await db.annualAuditPlan.findMany({
    where: { tenantId },
    orderBy: [{ fiscalYear: "desc" }, { version: "desc" }],
    select: {
      id: true,
      tenantId: true,
      fiscalYear: true,
      version: true,
      status: true,
      createdById: true,
      createdAt: true,
      submittedById: true,
      submittedAt: true,
      approvedById: true,
      approvedAt: true,
      boardResolutionRef: true,
      boardApprovedAt: true,
      returnReason: true,
      snapshot: true,
    },
  });
  assertTenant(plans, tenantId);
  if (plans.length === 0) return [];

  const userIds = [
    ...new Set(
      plans
        .flatMap((p) => [p.createdById, p.submittedById, p.approvedById])
        .filter((id): id is string => !!id),
    ),
  ];
  const users = await db.user.findMany({
    where: { tenantId, id: { in: userIds } },
    select: { id: true, name: true },
  });
  const person = (id: string | null): PersonRef => {
    if (!id) return null;
    const user = users.find((u) => u.id === id);
    return { id, name: user?.name ?? "Former user" };
  };

  const view = (p: (typeof plans)[number]): AnnualPlanVersionView => ({
    id: p.id,
    fiscalYear: p.fiscalYear,
    version: p.version,
    status: p.status,
    createdBy: person(p.createdById),
    createdAt: p.createdAt,
    submittedBy: person(p.submittedById),
    submittedAt: p.submittedAt,
    approvedBy: person(p.approvedById),
    approvedAt: p.approvedAt,
    boardResolutionRef: p.boardResolutionRef,
    boardApprovedAt: p.boardApprovedAt,
    returnReason: p.returnReason,
    hasSnapshot: p.snapshot !== null,
  });

  // Plans arrive newest version first within each year.
  const currentIds = new Map<number, string>();
  for (const p of plans) {
    if (!currentIds.has(p.fiscalYear)) currentIds.set(p.fiscalYear, p.id);
  }

  const engagements = await db.auditEngagement.findMany({
    where: {
      tenantId,
      auditPlan: { tenantId, annualPlanId: { in: [...currentIds.values()] } },
    },
    select: {
      tenantId: true,
      auditType: true,
      status: true,
      auditPlan: { select: { annualPlanId: true } },
    },
  });
  assertTenant(engagements, tenantId);

  const years: AnnualPlanYearView[] = [];
  for (const [fiscalYear, currentId] of currentIds) {
    const versions = plans.filter((p) => p.fiscalYear === fiscalYear);
    const current = versions.find((p) => p.id === currentId)!;
    const engagementCount = engagements.filter(
      (e) => e.auditPlan.annualPlanId === currentId && countsTowardPlan(e),
    ).length;
    years.push({
      fiscalYear,
      current: { ...view(current), engagementCount },
      versions: versions.map(view),
    });
  }
  return years;
}

// ─── getAnnualPlanExport ────────────────────────────────────────────────────

/**
 * The schedule of one version for "Export for Board": the frozen snapshot
 * when there is one, else (a draft never submitted) the live schedule built
 * the same way. Null when the version is not this tenant's.
 */
export async function getAnnualPlanExport(
  session: Session,
  annualPlanId: string,
): Promise<AnnualPlanExport | null> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);

  const plan = await db.annualAuditPlan.findFirst({
    where: { id: annualPlanId, tenantId },
    select: {
      tenantId: true,
      fiscalYear: true,
      version: true,
      status: true,
      boardResolutionRef: true,
      boardApprovedAt: true,
      snapshot: true,
    },
  });
  if (!plan) return null;
  assertTenant([plan], tenantId);

  const base = {
    fiscalYear: plan.fiscalYear,
    version: plan.version,
    status: plan.status,
    boardResolutionRef: plan.boardResolutionRef,
    boardApprovedAt: plan.boardApprovedAt,
  };

  const snapshot = parseAnnualPlanSnapshot(plan.snapshot);
  if (snapshot) {
    return { ...base, fromSnapshot: true, rows: snapshot.rows };
  }

  const engagements = await db.auditEngagement.findMany({
    where: planEngagementsWhere(tenantId, annualPlanId),
    select: { ...PLAN_ENGAGEMENT_SELECT, tenantId: true },
  });
  assertTenant(engagements, tenantId);
  return { ...base, fromSnapshot: false, rows: buildSnapshotRows(engagements) };
}

// ─── Transaction helpers for the annual plan actions ────────────────────────
//
// These take the `tx` handed out by withAuditedMutation (never open their own
// client: that would drop the actor GUCs the audit trigger reads). tenantId is
// the session's, passed down by the action.

/** A refusal whose message is safe to show the user as-is. */
export class AnnualPlanActionError extends Error {}

/**
 * Lock one version's row FOR UPDATE, then read it. Every status move
 * (submit, return, approve, board approval, revise) starts here, and a
 * regenerate takes the same lock (generate-annual-plan.ts), so they queue
 * on the row: the second one reads the first one's
 * committed status and its transition check refuses it. Anything the caller
 * reads after this call (engagements for the snapshot, say) is read under
 * the lock too.
 */
export async function findAnnualPlanInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  annualPlanId: string,
) {
  if (!(await lockAnnualAuditPlan(tx, tenantId, annualPlanId))) {
    throw new AnnualPlanActionError("Annual plan not found.");
  }
  const plan = await tx.annualAuditPlan.findFirst({
    where: { id: annualPlanId, tenantId },
    select: {
      id: true,
      tenantId: true,
      fiscalYear: true,
      version: true,
      status: true,
      submittedById: true,
    },
  });
  if (!plan) throw new AnnualPlanActionError("Annual plan not found.");
  if (plan.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  return plan;
}

/**
 * Move a version out of `from`, only if it is still in `from`. Two people
 * acting on the same version at once: the second gets a clear refusal
 * instead of overwriting the first.
 */
export async function moveAnnualPlanStatus(
  tx: Prisma.TransactionClient,
  tenantId: string,
  annualPlanId: string,
  from: AnnualPlanStatus,
  data: Prisma.AnnualAuditPlanUpdateManyMutationInput,
) {
  const { count } = await tx.annualAuditPlan.updateMany({
    where: { id: annualPlanId, tenantId, status: from },
    data,
  });
  if (count !== 1) {
    throw new AnnualPlanActionError(
      "The plan changed while you were working on it. Reload the page.",
    );
  }
}
