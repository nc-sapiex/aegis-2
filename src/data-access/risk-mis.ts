import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prismaForTenant } from "./prisma";
import {
  evaluateDashboards,
  quarterFromOrdinal,
  quarterOrdinal,
  valuesForQuarter,
  type EvaluatedDashboard,
  type QuarterRef,
  type StoredMetric,
  type UcbTierValue,
} from "@/lib/risk-mis-engine";

/**
 * RMC/Board risk MIS (SDD p70): quarterly RegulatoryMetric reads and the
 * upsert the inputs action runs inside withAuditedMutation.
 *
 * Callers pass tenantId from the session (getRequiredSession) only.
 */

function assertTenant(rows: readonly { tenantId: string }[], tenantId: string) {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

export async function getRiskMisTenantProfile(tenantId: string): Promise<{
  name: string;
  tier: UcbTierValue;
}> {
  const tenant = await prismaForTenant(tenantId).tenant.findFirst({
    where: { id: tenantId },
    select: { id: true, name: true, tier: true },
  });
  if (!tenant) throw new Error("Tenant not found");
  if (tenant.id !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  return { name: tenant.name, tier: tenant.tier };
}

export interface RegulatoryMetricRow extends StoredMetric {
  remarks: string | null;
  source: string;
  updatedAt: Date;
}

/** Rows for the `count` quarters ending at `end`, for current values and trends. */
export async function getRegulatoryMetricRows(
  tenantId: string,
  end: QuarterRef,
  count: number,
): Promise<RegulatoryMetricRow[]> {
  const endOrd = quarterOrdinal(end);
  const first = quarterFromOrdinal(endOrd - count + 1);
  const rows = await prismaForTenant(tenantId).regulatoryMetric.findMany({
    where: {
      tenantId,
      fiscalYear: { gte: first.fiscalYear, lte: end.fiscalYear },
    },
    select: {
      tenantId: true,
      fiscalYear: true,
      quarter: true,
      metricKey: true,
      value: true,
      remarks: true,
      source: true,
      updatedAt: true,
    },
  });
  assertTenant(rows, tenantId);
  return rows
    .map((r) => ({
      fiscalYear: r.fiscalYear,
      quarter: r.quarter,
      metricKey: r.metricKey,
      value: Number(r.value),
      remarks: r.remarks,
      source: r.source,
      updatedAt: r.updatedAt,
    }))
    .filter((r) => {
      const ord = quarterOrdinal(r);
      return ord >= endOrd - count + 1 && ord <= endOrd;
    });
}

/** Quarters that have any input, newest first. */
export async function getRegulatoryMetricQuarters(
  tenantId: string,
): Promise<QuarterRef[]> {
  const rows = await prismaForTenant(tenantId).regulatoryMetric.findMany({
    where: { tenantId },
    select: { tenantId: true, fiscalYear: true, quarter: true },
    distinct: ["fiscalYear", "quarter"],
  });
  assertTenant(rows, tenantId);
  return rows
    .map((r) => ({ fiscalYear: r.fiscalYear, quarter: r.quarter }))
    .sort((a, b) => quarterOrdinal(b) - quarterOrdinal(a));
}

export interface RiskMisView {
  bankName: string;
  tier: UcbTierValue;
  quarter: QuarterRef;
  values: Record<string, number>;
  remarks: Record<string, string>;
  dashboards: EvaluatedDashboard[];
  /** Eight quarters ending at `quarter`, for trend charts. */
  history: StoredMetric[];
  lastUpdatedAt: Date | null;
}

export async function getRiskMisView(
  tenantId: string,
  quarter: QuarterRef,
): Promise<RiskMisView> {
  const [profile, rows] = await Promise.all([
    getRiskMisTenantProfile(tenantId),
    getRegulatoryMetricRows(tenantId, quarter, 8),
  ]);
  const values = valuesForQuarter(rows, quarter);
  const remarks: Record<string, string> = {};
  let lastUpdatedAt: Date | null = null;
  for (const r of rows) {
    if (r.fiscalYear !== quarter.fiscalYear || r.quarter !== quarter.quarter)
      continue;
    if (r.remarks) remarks[r.metricKey] = r.remarks;
    if (!lastUpdatedAt || r.updatedAt > lastUpdatedAt)
      lastUpdatedAt = r.updatedAt;
  }
  return {
    bankName: profile.name,
    tier: profile.tier,
    quarter,
    values,
    remarks,
    dashboards: evaluateDashboards(values, { tier: profile.tier }),
    history: rows.map(({ fiscalYear, quarter: q, metricKey, value }) => ({
      fiscalYear,
      quarter: q,
      metricKey,
      value,
    })),
    lastUpdatedAt,
  };
}

// ─── Writes (inside withAuditedMutation; pass its tx) ──────────────────────

export interface RegulatoryMetricInput {
  metricKey: string;
  /** null clears the quarter's value for this key. */
  value: number | null;
  remarks: string | null;
}

export async function saveRegulatoryMetrics(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  quarter: QuarterRef,
  inputs: readonly RegulatoryMetricInput[],
  source: "MANUAL" | "CSV" = "MANUAL",
): Promise<{ saved: number; cleared: number }> {
  let saved = 0;
  const clearKeys: string[] = [];
  for (const input of inputs) {
    if (input.value === null) {
      clearKeys.push(input.metricKey);
      continue;
    }
    await tx.regulatoryMetric.upsert({
      where: {
        tenantId_fiscalYear_quarter_metricKey: {
          tenantId,
          fiscalYear: quarter.fiscalYear,
          quarter: quarter.quarter,
          metricKey: input.metricKey,
        },
      },
      create: {
        tenantId,
        fiscalYear: quarter.fiscalYear,
        quarter: quarter.quarter,
        metricKey: input.metricKey,
        value: input.value,
        remarks: input.remarks,
        source,
        enteredById: userId,
      },
      update: {
        value: input.value,
        remarks: input.remarks,
        source,
        enteredById: userId,
      },
    });
    saved++;
  }
  let cleared = 0;
  if (clearKeys.length > 0) {
    const res = await tx.regulatoryMetric.deleteMany({
      where: {
        tenantId,
        fiscalYear: quarter.fiscalYear,
        quarter: quarter.quarter,
        metricKey: { in: clearKeys },
      },
    });
    cleared = res.count;
  }
  return { saved, cleared };
}
