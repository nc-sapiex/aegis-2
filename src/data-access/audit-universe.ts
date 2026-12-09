import "server-only";
import { prismaForTenant } from "./prisma";
import { computeEntityRisk } from "@/lib/risk-register-engine";
import type { AuditType } from "@/lib/audit-universe-engine";

/**
 * Unified audit universe reads (SDD M14). Every query names tenantId and
 * every returned row is checked against it (step-4 assertion).
 */

function assertTenant(rows: { tenantId: string }[], tenantId: string): void {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
}

function num(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export interface CoverageRow {
  id: string;
  auditType: AuditType;
  frequencyOverride: number | null;
  surpriseRequired: boolean;
  lastAuditDate: Date | null;
  lastAuditRating: string | null;
}

export interface UniverseEntityRow {
  id: string;
  name: string;
  entityType: string;
  description: string | null;
  status: string;
  branchId: string | null;
  recordedScore: number | null;
  baseScore: number | null;
  compositeScore: number | null;
  openRiskCount: number;
  coverages: CoverageRow[];
}

const ENTITY_INCLUDE = {
  branch: { select: { ramScore: true } },
  coverages: { orderBy: { auditType: "asc" as const } },
  riskRegisters: {
    select: {
      tenantId: true,
      residualScore: true,
      status: true,
      kris: { select: { breachStatus: true } },
    },
  },
};

type EntityWithIncludes = {
  id: string;
  tenantId: string;
  name: string;
  entityType: string;
  description: string | null;
  status: string;
  branchId: string | null;
  riskScore: unknown;
  branch: { ramScore: unknown } | null;
  coverages: {
    id: string;
    tenantId: string;
    auditType: string;
    frequencyOverride: number | null;
    surpriseRequired: boolean;
    lastAuditDate: Date | null;
    lastAuditRating: string | null;
  }[];
  riskRegisters: {
    tenantId: string;
    residualScore: unknown;
    status: string;
    kris: { breachStatus: string }[];
  }[];
};

function toRow(e: EntityWithIncludes, tenantId: string): UniverseEntityRow {
  assertTenant([e, ...e.coverages, ...e.riskRegisters], tenantId);
  const recordedScore = num(e.riskScore);
  const baseScore =
    e.entityType === "BRANCH" && e.branch?.ramScore != null
      ? Number(e.branch.ramScore)
      : recordedScore;
  const { compositeScore } = computeEntityRisk({
    baseScore,
    risks: e.riskRegisters.map((r) => ({
      residualScore: Number(r.residualScore),
      status: r.status,
      kriStatuses: r.kris.map((k) => k.breachStatus),
    })),
  });
  return {
    id: e.id,
    name: e.name,
    entityType: e.entityType,
    description: e.description,
    status: e.status,
    branchId: e.branchId,
    recordedScore,
    baseScore,
    compositeScore,
    openRiskCount: e.riskRegisters.filter(
      (r) => r.status === "OPEN" || r.status === "ACCEPTED",
    ).length,
    coverages: e.coverages.map((c) => ({
      id: c.id,
      auditType: c.auditType as AuditType,
      frequencyOverride: c.frequencyOverride,
      surpriseRequired: c.surpriseRequired,
      lastAuditDate: c.lastAuditDate,
      lastAuditRating: c.lastAuditRating,
    })),
  };
}

export async function listUniverseEntities(
  tenantId: string,
): Promise<UniverseEntityRow[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.auditUniverseEntity.findMany({
    where: { tenantId },
    include: ENTITY_INCLUDE,
    orderBy: [{ entityType: "asc" }, { name: "asc" }],
  });
  return rows.map((e) => toRow(e, tenantId));
}

export async function getUniverseEntity(tenantId: string, entityId: string) {
  const db = prismaForTenant(tenantId);
  const entity = await db.auditUniverseEntity.findFirst({
    where: { id: entityId, tenantId },
    include: ENTITY_INCLUDE,
  });
  if (!entity) return null;
  const row = toRow(entity, tenantId);

  const risks = await db.riskRegister.findMany({
    where: { tenantId, entityId },
    select: {
      id: true,
      tenantId: true,
      riskStatement: true,
      riskCategory: true,
      residualScore: true,
      status: true,
    },
    orderBy: { residualScore: "desc" },
  });
  assertTenant(risks, tenantId);

  return {
    ...row,
    risks: risks.map((r) => ({
      id: r.id,
      riskStatement: r.riskStatement,
      riskCategory: r.riskCategory,
      residualScore: Number(r.residualScore),
      status: r.status,
    })),
  };
}

export type UniverseEntityDetail = NonNullable<
  Awaited<ReturnType<typeof getUniverseEntity>>
>;
