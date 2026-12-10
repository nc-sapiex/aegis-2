import "server-only";
import { prismaForTenant } from "./prisma";
import {
  computeEntityRisk,
  derivePlanInput,
  type ControlEffectiveness,
  type Priority,
  type SimulationEntity,
} from "@/lib/risk-register-engine";

/**
 * Enterprise risk register reads (SDD M8). Every query names tenantId and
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

export interface RiskRow {
  id: string;
  entityId: string;
  entityName: string;
  entityType: string;
  riskStatement: string;
  riskCategory: string;
  likelihood: number;
  impact: number;
  controlEffectiveness: string;
  inherentScore: number;
  residualScore: number;
  status: string;
  ownerName: string | null;
  nextReviewDue: Date | null;
  kriCounts: { normal: number; warning: number; breach: number };
}

export async function listRisks(tenantId: string): Promise<RiskRow[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.riskRegister.findMany({
    where: { tenantId },
    include: {
      entity: { select: { name: true, entityType: true } },
      riskOwnerUser: { select: { name: true } },
      kris: { select: { breachStatus: true } },
    },
    orderBy: [{ residualScore: "desc" }, { createdAt: "asc" }],
  });
  assertTenant(rows, tenantId);

  return rows.map((r) => ({
    id: r.id,
    entityId: r.entityId,
    entityName: r.entity.name,
    entityType: r.entity.entityType,
    riskStatement: r.riskStatement,
    riskCategory: r.riskCategory,
    likelihood: r.likelihood,
    impact: r.impact,
    controlEffectiveness: r.controlEffectiveness,
    inherentScore: Number(r.inherentScore),
    residualScore: Number(r.residualScore),
    status: r.status,
    ownerName: r.riskOwnerUser?.name ?? r.riskOwner ?? null,
    nextReviewDue: r.nextReviewDue,
    kriCounts: {
      normal: r.kris.filter((k) => k.breachStatus === "NORMAL").length,
      warning: r.kris.filter((k) => k.breachStatus === "WARNING").length,
      breach: r.kris.filter((k) => k.breachStatus === "BREACH").length,
    },
  }));
}

export async function getRiskDetail(tenantId: string, riskId: string) {
  const db = prismaForTenant(tenantId);
  const risk = await db.riskRegister.findFirst({
    where: { id: riskId, tenantId },
    include: {
      entity: { select: { id: true, name: true, entityType: true } },
      riskOwnerUser: { select: { id: true, name: true } },
      kris: { orderBy: { name: "asc" } },
      riskAuditLinkages: {
        include: {
          engagement: {
            select: {
              id: true,
              auditNumber: true,
              status: true,
              auditType: true,
              branch: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!risk) return null;
  assertTenant([risk, ...risk.kris, ...risk.riskAuditLinkages], tenantId);

  return {
    id: risk.id,
    entity: risk.entity,
    riskStatement: risk.riskStatement,
    riskCategory: risk.riskCategory,
    likelihood: risk.likelihood,
    impact: risk.impact,
    controlEffectiveness: risk.controlEffectiveness as ControlEffectiveness,
    inherentScore: Number(risk.inherentScore),
    controlScore: Number(risk.controlScore),
    residualScore: Number(risk.residualScore),
    status: risk.status,
    mitigationPlan: risk.mitigationPlan,
    owner: risk.riskOwnerUser,
    lastAuditedAt: risk.lastAuditedAt,
    nextReviewDue: risk.nextReviewDue,
    kris: risk.kris.map((k) => ({
      id: k.id,
      name: k.name,
      description: k.description,
      unit: k.unit,
      direction: k.direction,
      frequency: k.frequency,
      currentValue: num(k.currentValue),
      thresholdLow: num(k.thresholdLow),
      thresholdHigh: num(k.thresholdHigh),
      breachStatus: k.breachStatus,
      lastUpdated: k.lastUpdated,
    })),
    linkages: risk.riskAuditLinkages.map((l) => ({
      id: l.id,
      thematicArea: l.thematicArea,
      linkageType: l.linkageType,
      engagement: l.engagement,
    })),
  };
}

export type RiskDetail = NonNullable<Awaited<ReturnType<typeof getRiskDetail>>>;

export async function listRiskOwnerOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const users = await db.user.findMany({
    where: { tenantId, status: "ACTIVE" },
    select: { id: true, name: true, tenantId: true },
    orderBy: { name: "asc" },
  });
  for (const u of users) {
    if (u.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
  return users.map((u) => ({ id: u.id, name: u.name }));
}

export async function listEntityOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const rows = await db.auditUniverseEntity.findMany({
    where: { tenantId, status: "ACTIVE" },
    select: { id: true, name: true, entityType: true, tenantId: true },
    orderBy: [{ entityType: "asc" }, { name: "asc" }],
  });
  assertTenant(rows, tenantId);
  return rows.map(({ id, name, entityType }) => ({ id, name, entityType }));
}

export async function listEngagementOptions(tenantId: string) {
  const db = prismaForTenant(tenantId);
  const rows = await db.auditEngagement.findMany({
    where: { tenantId },
    select: {
      id: true,
      tenantId: true,
      auditNumber: true,
      status: true,
      auditType: true,
      branch: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  assertTenant(rows, tenantId);
  return rows.map((e) => ({
    id: e.id,
    label: `${e.auditNumber ?? e.auditType ?? "Engagement"}${e.branch ? ` · ${e.branch.name}` : ""} · ${e.status}`,
  }));
}

export interface PlanEntity extends SimulationEntity {
  entityType: string;
  branchId: string | null;
  /** Risk id → statement, for labelling simulation rows. */
  riskLabels: Record<string, string>;
  residualScores: {
    residualScore: number;
    status: string;
    kriStatuses: string[];
  }[];
}

/**
 * Active auditable entities with their live risk inputs. A branch's base
 * score is its cached RAM score; any other entity's is its recorded score.
 */
export async function getPlanEntities(tenantId: string): Promise<PlanEntity[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.auditUniverseEntity.findMany({
    where: { tenantId, status: "ACTIVE" },
    include: {
      branch: { select: { ramScore: true } },
      riskRegisters: {
        select: {
          id: true,
          tenantId: true,
          riskStatement: true,
          likelihood: true,
          impact: true,
          controlEffectiveness: true,
          residualScore: true,
          status: true,
          kris: { select: { breachStatus: true } },
        },
      },
    },
    orderBy: [{ entityType: "asc" }, { name: "asc" }],
  });
  assertTenant(rows, tenantId);

  return rows.map((e) => {
    assertTenant(e.riskRegisters, tenantId);
    const baseScore =
      e.entityType === "BRANCH" && e.branch?.ramScore != null
        ? Number(e.branch.ramScore)
        : num(e.riskScore);
    return {
      id: e.id,
      name: e.name,
      entityType: e.entityType,
      branchId: e.branchId,
      baseScore,
      risks: e.riskRegisters.map((r) => ({
        id: r.id,
        likelihood: r.likelihood,
        impact: r.impact,
        controlEffectiveness: r.controlEffectiveness as ControlEffectiveness,
        status: r.status,
        kriStatuses: r.kris.map((k) => k.breachStatus),
      })),
      riskLabels: Object.fromEntries(
        e.riskRegisters.map((r) => [r.id, r.riskStatement]),
      ),
      residualScores: e.riskRegisters.map((r) => ({
        residualScore: Number(r.residualScore),
        status: r.status,
        kriStatuses: r.kris.map((k) => k.breachStatus),
      })),
    };
  });
}

export interface RiskPlanInput {
  entityId: string;
  name: string;
  entityType: string;
  branchId: string | null;
  baseScore: number | null;
  registerScore: number | null;
  compositeScore: number | null;
  driver: "BASE" | "REGISTER" | "NONE";
  priority: Priority;
  frequencyMonths: number;
}

/**
 * Risk-register inputs to audit planning: per entity, the composite of RAM
 * (or recorded) score and the live register, with the RBIA priority and
 * frequency it implies. Sorted riskiest first. The planning module reads this
 * alongside the 19-parameter RAM model (SDD p.43, "Enhanced Risk-Based Plan
 * Inputs").
 */
export async function getRiskPlanInputs(
  tenantId: string,
): Promise<RiskPlanInput[]> {
  const entities = await getPlanEntities(tenantId);
  return entities
    .map((e) => {
      const risk = computeEntityRisk({
        baseScore: e.baseScore,
        risks: e.residualScores,
      });
      const plan = derivePlanInput(risk.compositeScore);
      return {
        entityId: e.id,
        name: e.name,
        entityType: e.entityType,
        branchId: e.branchId,
        baseScore: e.baseScore,
        registerScore: risk.registerScore,
        compositeScore: risk.compositeScore,
        driver: risk.driver,
        priority: plan.priority,
        frequencyMonths: plan.frequencyMonths,
      };
    })
    .sort((a, b) => (b.compositeScore ?? 0) - (a.compositeScore ?? 0));
}
