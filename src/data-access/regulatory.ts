import "server-only";
import { prismaForTenant } from "./prisma";

/**
 * Regulatory Observation & Follow-up Hub (SDD M19) — reads.
 *
 * Every function takes the session's tenantId (callers pass
 * session.user.tenantId), filters by it, and asserts on the way out
 * (src/data-access/README.md, the 5-step pattern).
 */

function assertTenant(rows: { tenantId: string }[], tenantId: string) {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

export interface RegulatoryListFilters {
  source?: string;
  atrStatus?: string;
  referenceNo?: string;
  /** Exclude accepted (closed) paras. */
  openOnly?: boolean;
}

export async function listRegulatoryObservations(
  tenantId: string,
  filters: RegulatoryListFilters = {},
) {
  const db = prismaForTenant(tenantId);
  const rows = await db.regulatoryObservation.findMany({
    where: {
      tenantId,
      ...(filters.source ? { source: filters.source } : {}),
      ...(filters.atrStatus ? { atrStatus: filters.atrStatus } : {}),
      ...(filters.referenceNo ? { referenceNo: filters.referenceNo } : {}),
      ...(filters.openOnly && !filters.atrStatus
        ? { atrStatus: { not: "ACCEPTED" } }
        : {}),
    },
    select: {
      id: true,
      tenantId: true,
      source: true,
      referenceNo: true,
      paraNo: true,
      description: true,
      severity: true,
      riskCategory: true,
      atrStatus: true,
      dateReceived: true,
      responseDueDate: true,
      submittedAt: true,
      acceptedAt: true,
      escalationLevel: true,
      paraActions: {
        where: { tenantId },
        select: {
          status: true,
          ownerDepartment: true,
          ownerBranch: { select: { name: true } },
        },
      },
    },
    orderBy: [{ dateReceived: "asc" }, { referenceNo: "asc" }],
    take: 1000,
  });
  assertTenant(rows, tenantId);
  return rows;
}

export type RegulatoryListRow = Awaited<
  ReturnType<typeof listRegulatoryObservations>
>[number];

/** Distinct report references, for the filter and the export picker. */
export async function listRegulatoryReferences(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const groups = await db.regulatoryObservation.groupBy({
    by: ["tenantId", "source", "referenceNo"],
    where: { tenantId },
    _count: { _all: true },
    orderBy: { referenceNo: "asc" },
  });
  assertTenant(groups, tenantId);
  return groups.map((g) => ({
    source: g.source,
    referenceNo: g.referenceNo,
    paraCount: g._count._all,
  }));
}

export async function getRegulatoryObservation(tenantId: string, id: string) {
  const db = prismaForTenant(tenantId);
  const row = await db.regulatoryObservation.findFirst({
    where: { id, tenantId },
    include: {
      paraActions: {
        where: { tenantId },
        orderBy: { createdAt: "asc" },
        include: {
          ownerBranch: { select: { id: true, code: true, name: true } },
          ownerUser: { select: { id: true, name: true } },
          linkedObservation: {
            select: { id: true, title: true, status: true },
          },
          linkedComplianceItem: {
            select: {
              id: true,
              status: true,
              observation: { select: { title: true } },
            },
          },
        },
      },
      atrEvents: {
        where: { tenantId },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!row) return null;
  assertTenant([row, ...row.paraActions, ...row.atrEvents], tenantId);

  const actorIds = [
    row.createdById,
    row.atrPreparedById,
    row.atrApprovedById,
    row.submittedById,
    ...row.atrEvents.map((e) => e.actorId),
  ].filter((v): v is string => Boolean(v));
  const users = actorIds.length
    ? await db.user.findMany({
        where: { tenantId, id: { in: [...new Set(actorIds)] } },
        select: { id: true, name: true, tenantId: true },
      })
    : [];
  assertTenant(
    users.map((u) => ({ tenantId: u.tenantId ?? "" })),
    tenantId,
  );
  const names: Record<string, string> = Object.fromEntries(
    users.map((u) => [u.id, u.name ?? "Unknown user"]),
  );

  return { ...row, actorNames: names };
}

export type RegulatoryDetail = NonNullable<
  Awaited<ReturnType<typeof getRegulatoryObservation>>
>;

/**
 * Choices for the para-to-action form: branches, active users, and the
 * internal records a para may ride on (issued observations, open
 * compliance items).
 */
export async function getParaActionOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const [branches, users, observations, complianceItems] = await Promise.all([
    db.branch.findMany({
      where: { tenantId },
      select: { id: true, code: true, name: true, tenantId: true },
      orderBy: { code: "asc" },
    }),
    db.user.findMany({
      where: { tenantId, status: "ACTIVE" },
      select: { id: true, name: true, tenantId: true },
      orderBy: { name: "asc" },
    }),
    db.observation.findMany({
      where: { tenantId, status: { not: "DRAFT" } },
      select: {
        id: true,
        title: true,
        tenantId: true,
        branch: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    db.complianceItem.findMany({
      where: { tenantId, status: { not: "CLOSED" } },
      select: {
        id: true,
        status: true,
        tenantId: true,
        observation: { select: { title: true } },
      },
      orderBy: { dueDate: "asc" },
      take: 300,
    }),
  ]);
  assertTenant(branches, tenantId);
  assertTenant(
    users.map((u) => ({ tenantId: u.tenantId ?? "" })),
    tenantId,
  );
  assertTenant(observations, tenantId);
  assertTenant(complianceItems, tenantId);

  return {
    branches: branches.map(({ id, code, name }) => ({ id, code, name })),
    users: users.map(({ id, name }) => ({ id, name: name ?? "Unnamed user" })),
    observations: observations.map((o) => ({
      id: o.id,
      label: o.branch ? `${o.title} (${o.branch.name})` : o.title,
    })),
    complianceItems: complianceItems.map((c) => ({
      id: c.id,
      label: `${c.observation.title} — ${c.status.replace(/_/g, " ").toLowerCase()}`,
    })),
  };
}

export type ParaActionOptions = Awaited<
  ReturnType<typeof getParaActionOptions>
>;

export interface AtrExportFilter {
  source?: string;
  referenceNo?: string;
}

/** Rows for the ATR export (XLSX and PDF), one per para with its actions. */
export async function getAtrExportRows(
  tenantId: string,
  filter: AtrExportFilter = {},
) {
  const db = prismaForTenant(tenantId);
  const rows = await db.regulatoryObservation.findMany({
    where: {
      tenantId,
      ...(filter.source ? { source: filter.source } : {}),
      ...(filter.referenceNo ? { referenceNo: filter.referenceNo } : {}),
    },
    select: {
      tenantId: true,
      source: true,
      referenceNo: true,
      paraNo: true,
      riskCategory: true,
      severity: true,
      description: true,
      dateReceived: true,
      responseDueDate: true,
      atrStatus: true,
      atrText: true,
      atrApprovedAt: true,
      submittedAt: true,
      submissionReference: true,
      acceptedAt: true,
      rbiComments: true,
      paraActions: {
        where: { tenantId },
        select: {
          description: true,
          ownerDepartment: true,
          status: true,
          targetDate: true,
          ownerBranch: { select: { name: true } },
          ownerUser: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ referenceNo: "asc" }, { paraNo: "asc" }],
    take: 2000,
  });
  assertTenant(rows, tenantId);
  return rows;
}

export type AtrExportRow = Awaited<ReturnType<typeof getAtrExportRows>>[number];
