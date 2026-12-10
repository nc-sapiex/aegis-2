import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prismaForTenant } from "./prisma";
import {
  isHousekeepingMetricType,
  isMonthPeriod,
  metricHasMeasure,
  resolveThresholds,
  summariseHousekeeping,
  type BranchRef,
  type HousekeepingMeasure,
  type HousekeepingMetricType,
  type HousekeepingSummary,
  type MetricReading,
  type ThresholdTable,
} from "@/lib/housekeeping-engine";

/**
 * Housekeeping risk metrics (SDD p65) — reads for the Housekeeping Health
 * dashboard and the inspection pack, and the upserts the server actions run
 * inside withAuditedMutation.
 *
 * Callers pass tenantId from the session (getRequiredSession) only.
 */

function assertTenant(rows: readonly { tenantId: string }[], tenantId: string) {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

export interface HousekeepingReadingRow extends MetricReading {
  id: string;
  openingAmount: number;
  remarks: string | null;
  updatedAt: Date;
}

function toReading(row: {
  id: string;
  branchId: string;
  metricType: string;
  period: string;
  openingBalance: unknown;
  closingBalance: unknown;
  entriesCount: number;
  agingDays: number | null;
  remarks: string | null;
  updatedAt: Date;
}): HousekeepingReadingRow | null {
  if (!isHousekeepingMetricType(row.metricType)) return null;
  const type = row.metricType;
  return {
    id: row.id,
    branchId: row.branchId,
    metricType: type,
    period: row.period,
    count: metricHasMeasure(type, "COUNT") ? row.entriesCount : null,
    amount: metricHasMeasure(type, "AMOUNT")
      ? Number(row.closingBalance)
      : null,
    ageDays: metricHasMeasure(type, "AGE_DAYS") ? row.agingDays : null,
    openingAmount: Number(row.openingBalance),
    remarks: row.remarks,
    updatedAt: row.updatedAt,
  };
}

export async function getHousekeepingBranches(
  tenantId: string,
): Promise<BranchRef[]> {
  const rows = await prismaForTenant(tenantId).branch.findMany({
    where: { tenantId },
    select: { id: true, tenantId: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  assertTenant(rows, tenantId);
  return rows.map(({ id, code, name }) => ({ id, code, name }));
}

export async function getHousekeepingThresholdTable(
  tenantId: string,
): Promise<ThresholdTable> {
  const rows = await prismaForTenant(tenantId).housekeepingThreshold.findMany({
    where: { tenantId },
    select: {
      tenantId: true,
      metricType: true,
      measure: true,
      amber: true,
      red: true,
    },
  });
  assertTenant(rows, tenantId);
  return resolveThresholds(
    rows.map((r) => ({
      metricType: r.metricType,
      measure: r.measure,
      amber: Number(r.amber),
      red: Number(r.red),
    })),
  );
}

/** Month periods with any reading, newest first. Legacy quarter periods are skipped. */
export async function getHousekeepingPeriods(
  tenantId: string,
): Promise<string[]> {
  const rows = await prismaForTenant(tenantId).housekeepingMetric.findMany({
    where: { tenantId },
    select: { tenantId: true, period: true },
    distinct: ["period"],
    orderBy: { period: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => r.period).filter(isMonthPeriod);
}

export async function getHousekeepingReadings(
  tenantId: string,
  period: string,
): Promise<HousekeepingReadingRow[]> {
  const rows = await prismaForTenant(tenantId).housekeepingMetric.findMany({
    where: { tenantId, period },
    select: {
      id: true,
      tenantId: true,
      branchId: true,
      metricType: true,
      period: true,
      openingBalance: true,
      closingBalance: true,
      entriesCount: true,
      agingDays: true,
      remarks: true,
      updatedAt: true,
    },
  });
  assertTenant(rows, tenantId);
  return rows
    .map(toReading)
    .filter((r): r is HousekeepingReadingRow => r !== null);
}

export async function getHousekeepingSummary(
  tenantId: string,
  period: string,
): Promise<HousekeepingSummary> {
  const [branches, readings, thresholds] = await Promise.all([
    getHousekeepingBranches(tenantId),
    getHousekeepingReadings(tenantId, period),
    getHousekeepingThresholdTable(tenantId),
  ]);
  return summariseHousekeeping(period, branches, readings, thresholds);
}

/** Newest month period with data on or before `onOrBefore` ("YYYY-MM"). */
export async function getLatestHousekeepingPeriod(
  tenantId: string,
  onOrBefore: string,
): Promise<string | null> {
  const periods = await getHousekeepingPeriods(tenantId);
  return periods.find((p) => p <= onOrBefore) ?? null;
}

// ─── Writes (inside withAuditedMutation; pass its tx) ──────────────────────

export interface HousekeepingUpsert {
  branchId: string;
  metricType: HousekeepingMetricType;
  period: string;
  count: number | null;
  amount: number | null;
  ageDays: number | null;
  openingAmount?: number | null;
  remarks: string | null;
}

/**
 * Upsert readings on (tenant, branch, metric, period). Every branch must
 * belong to the tenant. Measures the metric does not use are stored as zero
 * or null so a later read ignores them.
 */
export async function upsertHousekeepingReadings(
  tx: Prisma.TransactionClient,
  tenantId: string,
  rows: readonly HousekeepingUpsert[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const branchIds = [...new Set(rows.map((r) => r.branchId))];
  const branches = await tx.branch.findMany({
    where: { tenantId, id: { in: branchIds } },
    select: { id: true, tenantId: true },
  });
  assertTenant(branches, tenantId);
  if (branches.length !== branchIds.length) {
    throw new Error("Branch not found");
  }

  for (const r of rows) {
    const uses = (m: HousekeepingMeasure) => metricHasMeasure(r.metricType, m);
    const data = {
      entriesCount: uses("COUNT") ? (r.count ?? 0) : 0,
      closingBalance: uses("AMOUNT") ? (r.amount ?? 0) : 0,
      openingBalance: uses("AMOUNT") ? (r.openingAmount ?? 0) : 0,
      agingDays: uses("AGE_DAYS") ? r.ageDays : null,
      remarks: r.remarks,
    };
    await tx.housekeepingMetric.upsert({
      where: {
        tenantId_branchId_metricType_period: {
          tenantId,
          branchId: r.branchId,
          metricType: r.metricType,
          period: r.period,
        },
      },
      create: {
        tenantId,
        branchId: r.branchId,
        metricType: r.metricType,
        period: r.period,
        ...data,
      },
      update: data,
    });
  }
  return rows.length;
}

export async function upsertHousekeepingThreshold(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  input: {
    metricType: HousekeepingMetricType;
    measure: HousekeepingMeasure;
    amber: number;
    red: number;
  },
) {
  return tx.housekeepingThreshold.upsert({
    where: {
      tenantId_metricType_measure: {
        tenantId,
        metricType: input.metricType,
        measure: input.measure,
      },
    },
    create: { tenantId, updatedById: userId, ...input },
    update: { amber: input.amber, red: input.red, updatedById: userId },
  });
}

/** Back to the engine default: drop the bank's override. */
export async function deleteHousekeepingThreshold(
  tx: Prisma.TransactionClient,
  tenantId: string,
  metricType: HousekeepingMetricType,
  measure: HousekeepingMeasure,
) {
  return tx.housekeepingThreshold.deleteMany({
    where: { tenantId, metricType, measure },
  });
}
