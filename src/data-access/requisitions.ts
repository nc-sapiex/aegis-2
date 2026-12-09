import "server-only";
import { prismaForTenant } from "./prisma";
import { withAuditedMutation, userActor } from "./audited-mutation";
import type { AuthSession as Session } from "@/lib/auth";
import type { Prisma } from "@/generated/prisma/client";
import {
  isBranchScopedRequisitionReader,
  requisitionProgress,
  resolveRequisitionTemplate,
  type RequisitionItemStatus,
  type RequisitionProgress,
  type RequisitionStatus,
  type RequisitionTemplateItem,
} from "@/lib/requisition-rules";
import defaultTemplate from "@/data/seed/requisition-template.json";

/**
 * Data Access Layer for pre-audit data requisitions (SDD M2).
 *
 * Canonical 5-step pattern (see settings.ts):
 * 1. Accept the session object — the only tenantId source
 * 2. prismaForTenant() — RLS isolation
 * 3. Explicit WHERE tenantId — belt-and-suspenders
 * 4. Runtime assertion — every returned row carries the session's tenantId
 * 5. Return typed data
 *
 * Branch Heads see only sent requisitions for branches in their
 * UserBranchAssignment; team roles see every requisition in the tenant.
 *
 * Spec: docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md §2.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_REQUISITION_TEMPLATE: readonly RequisitionTemplateItem[] =
  defaultTemplate;

function assertTenant(
  rows: readonly { tenantId: string }[],
  tenantId: string,
  where: string,
) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      console.error(`CRITICAL: Tenant ID mismatch in ${where}`, {
        expected: tenantId,
        received: row.tenantId,
      });
      throw new Error("Data isolation violation detected");
    }
  }
}

async function assignedBranchIds(session: Session): Promise<string[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const rows = await db.userBranchAssignment.findMany({
    where: { userId: session.user.id, tenantId },
    select: { branchId: true, tenantId: true },
  });
  assertTenant(rows, tenantId, "assignedBranchIds");
  return rows.map((row) => row.branchId);
}

// ─── Shapes ────────────────────────────────────────────────────────────────

export type RequisitionEvidenceView = {
  id: string;
  filename: string;
  fileSize: number;
  createdAt: Date;
};

export type RequisitionItemView = {
  id: string;
  sortOrder: number;
  title: string;
  description: string | null;
  status: RequisitionItemStatus;
  branchRemark: string | null;
  respondedAt: Date | null;
  reviewRemark: string | null;
  reviewedAt: Date | null;
  evidence: RequisitionEvidenceView[];
};

export type RequisitionView = {
  id: string;
  status: RequisitionStatus;
  dueDate: Date;
  sentAt: Date | null;
  closedAt: Date | null;
  sentById: string | null;
  engagement: {
    id: string;
    status: string;
    auditNumber: string | null;
    branchId: string | null;
    branchName: string | null;
    branchCode: string | null;
  };
  items: RequisitionItemView[];
  progress: RequisitionProgress;
};

const requisitionInclude = {
  engagement: {
    select: {
      id: true,
      status: true,
      auditNumber: true,
      branchId: true,
      branch: { select: { name: true, code: true } },
    },
  },
  items: {
    orderBy: { sortOrder: "asc" },
    include: {
      evidence: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          tenantId: true,
          filename: true,
          fileSize: true,
          createdAt: true,
        },
      },
    },
  },
} satisfies Prisma.DataRequisitionInclude;

type RequisitionRow = Prisma.DataRequisitionGetPayload<{
  include: typeof requisitionInclude;
}>;

function toView(row: RequisitionRow, tenantId: string): RequisitionView {
  assertTenant([row], tenantId, "toView");
  assertTenant(row.items, tenantId, "toView.items");
  for (const item of row.items) assertTenant(item.evidence, tenantId, "toView");

  const items: RequisitionItemView[] = row.items.map((item) => ({
    id: item.id,
    sortOrder: item.sortOrder,
    title: item.title,
    description: item.description,
    status: item.status,
    branchRemark: item.branchRemark,
    respondedAt: item.respondedAt,
    reviewRemark: item.reviewRemark,
    reviewedAt: item.reviewedAt,
    evidence: item.evidence.map((e) => ({
      id: e.id,
      filename: e.filename,
      fileSize: e.fileSize,
      createdAt: e.createdAt,
    })),
  }));

  return {
    id: row.id,
    status: row.status,
    dueDate: row.dueDate,
    sentAt: row.sentAt,
    closedAt: row.closedAt,
    sentById: row.sentById,
    engagement: {
      id: row.engagement.id,
      status: row.engagement.status,
      auditNumber: row.engagement.auditNumber,
      branchId: row.engagement.branchId,
      branchName: row.engagement.branch?.name ?? null,
      branchCode: row.engagement.branch?.code ?? null,
    },
    items,
    progress: requisitionProgress(items),
  };
}

// ─── Reads ─────────────────────────────────────────────────────────────────

/**
 * The engagement's requisition, for the Requisition tab. Null when none has
 * been started, or when a branch-scoped reader may not see it.
 */
export async function getRequisitionForEngagement(
  session: Session,
  engagementId: string,
): Promise<RequisitionView | null> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);

  const row = await db.dataRequisition.findFirst({
    where: { engagementId, tenantId },
    include: requisitionInclude,
  });
  if (!row) return null;

  if (isBranchScopedRequisitionReader(session.user.roles)) {
    const branches = await assignedBranchIds(session);
    if (
      row.status === "DRAFT" ||
      !row.engagement.branchId ||
      !branches.includes(row.engagement.branchId)
    ) {
      return null;
    }
  }

  return toView(row, tenantId);
}

/**
 * A requisition as the branch sees it. Always branch-scoped, whatever other
 * roles the user holds: the auditee pages answer for the user's own branches.
 */
export async function getRequisitionForBranch(
  session: Session,
  requisitionId: string,
): Promise<RequisitionView | null> {
  if (!UUID.test(requisitionId)) return null; // a hand-typed URL, not an error
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const branches = await assignedBranchIds(session);
  if (branches.length === 0) return null;

  const row = await db.dataRequisition.findFirst({
    where: {
      id: requisitionId,
      tenantId,
      status: { in: ["SENT", "CLOSED"] },
      engagement: { branchId: { in: branches } },
    },
    include: requisitionInclude,
  });
  return row ? toView(row, tenantId) : null;
}

export type BranchRequisitionListRow = {
  id: string;
  status: RequisitionStatus;
  dueDate: Date;
  sentAt: Date | null;
  branchName: string | null;
  auditNumber: string | null;
  progress: RequisitionProgress;
};

/** Sent and closed requisitions for the user's assigned branches. */
export async function listRequisitionsForBranch(
  session: Session,
): Promise<BranchRequisitionListRow[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const branches = await assignedBranchIds(session);
  if (branches.length === 0) return [];

  const rows = await db.dataRequisition.findMany({
    where: {
      tenantId,
      status: { in: ["SENT", "CLOSED"] },
      engagement: { branchId: { in: branches } },
    },
    orderBy: [{ status: "desc" }, { dueDate: "asc" }],
    select: {
      id: true,
      tenantId: true,
      status: true,
      dueDate: true,
      sentAt: true,
      engagement: {
        select: { auditNumber: true, branch: { select: { name: true } } },
      },
      items: { select: { status: true } },
    },
  });
  assertTenant(rows, tenantId, "listRequisitionsForBranch");

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    dueDate: row.dueDate,
    sentAt: row.sentAt,
    branchName: row.engagement.branch?.name ?? null,
    auditNumber: row.engagement.auditNumber,
    progress: requisitionProgress(row.items),
  }));
}

/**
 * Active Branch Heads assigned to a branch: the people a requisition goes to.
 */
export async function getBranchHeadRecipients(
  session: Session,
  branchId: string,
): Promise<{ id: string; name: string }[]> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const users = await db.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      roles: { has: "BRANCH_HEAD" },
      branchAssignments: { some: { branchId, tenantId } },
    },
    select: { id: true, name: true, tenantId: true },
    orderBy: { name: "asc" },
  });
  assertTenant(
    users.map((u) => ({ tenantId: u.tenantId ?? "" })),
    tenantId,
    "getBranchHeadRecipients",
  );
  return users.map((u) => ({ id: u.id, name: u.name }));
}

// ─── Template ──────────────────────────────────────────────────────────────

/**
 * The tenant's requisition template, or the standard UCB list, and which of
 * the two it is.
 */
export async function getRequisitionTemplateWithSource(
  session: Session,
): Promise<{ items: RequisitionTemplateItem[]; isDefault: boolean }> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const tenant = await db.tenant.findFirst({
    where: { id: tenantId },
    select: { id: true, settings: true },
  });
  if (tenant && tenant.id !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  const settings = tenant?.settings;
  const isDefault = !(
    settings &&
    typeof settings === "object" &&
    !Array.isArray(settings) &&
    Array.isArray((settings as Record<string, unknown>).requisitionTemplate)
  );
  return {
    items: resolveRequisitionTemplate(settings, DEFAULT_REQUISITION_TEMPLATE),
    isDefault,
  };
}

/** The tenant's requisition template, or the standard UCB list. */
export async function getRequisitionTemplate(
  session: Session,
): Promise<RequisitionTemplateItem[]> {
  return (await getRequisitionTemplateWithSource(session)).items;
}

/**
 * Replace the tenant's requisition template. Reads and merges
 * `tenant.settings` inside the audited transaction, so other settings keys
 * survive and a concurrent writer cannot be overwritten with a stale copy.
 */
export async function updateRequisitionTemplate(
  session: Session,
  items: RequisitionTemplateItem[],
): Promise<void> {
  const tenantId = session.user.tenantId;

  const updated = await withAuditedMutation(
    userActor(session),
    "tenant.requisition_template_updated",
    async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId },
        select: { id: true, settings: true },
      });
      if (!tenant) throw new Error("Tenant not found");
      const current =
        tenant.settings &&
        typeof tenant.settings === "object" &&
        !Array.isArray(tenant.settings)
          ? (tenant.settings as Record<string, unknown>)
          : {};
      return tx.tenant.update({
        where: { id: tenantId },
        data: {
          settings: {
            ...current,
            requisitionTemplate: items,
          } as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
    },
  );

  if (updated.id !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
}
