"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import {
  deleteHousekeepingThreshold,
  getHousekeepingBranches,
  getHousekeepingThresholdTable,
  upsertHousekeepingReadings,
  upsertHousekeepingThreshold,
  type HousekeepingUpsert,
} from "@/data-access/housekeeping";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import {
  evaluateReading,
  getMetricDefinition,
  isHousekeepingMeasure,
  monthPeriodLabel,
  parseHousekeepingCsv,
  validateReadingInput,
  validateThreshold,
  type ThresholdTable,
} from "@/lib/housekeeping-engine";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";
import {
  HousekeepingThresholdSchema,
  ImportHousekeepingCsvSchema,
  ResetHousekeepingThresholdSchema,
  SaveHousekeepingSchema,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

async function guard(): Promise<
  | { ok: true; session: Awaited<ReturnType<typeof getRequiredSession>> }
  | { ok: false; error: string }
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "housekeeping:manage")) {
    return {
      ok: false,
      error: "You do not have permission to record housekeeping metrics.",
    };
  }
  if (!(await isFeatureEnabled(session.user.tenantId, MODULE_FLAGS.riskMis))) {
    return { ok: false, error: "The Risk MIS module is not enabled." };
  }
  return { ok: true, session };
}

/**
 * In-app notice to the HIA for readings that newly cross the red age line
 * (SDD p65: the oldest entry's age triggers escalation). A reading that was
 * already escalated before this save is not notified again.
 */
async function notifyEscalations(
  tx: Prisma.TransactionClient,
  tenantId: string,
  rows: readonly HousekeepingUpsert[],
  thresholds: ThresholdTable,
  branchNames: Map<string, string>,
) {
  const previous = await tx.housekeepingMetric.findMany({
    where: {
      tenantId,
      OR: rows.map((r) => ({
        branchId: r.branchId,
        metricType: r.metricType,
        period: r.period,
      })),
    },
    select: {
      tenantId: true,
      branchId: true,
      metricType: true,
      period: true,
      agingDays: true,
    },
  });
  if (previous.some((p) => p.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
  const key = (r: { branchId: string; metricType: string; period: string }) =>
    `${r.branchId}|${r.metricType}|${r.period}`;
  const before = new Map(previous.map((p) => [key(p), p.agingDays]));

  const newly = rows.filter((r) => {
    const now = evaluateReading(
      { ...r, count: r.count, amount: r.amount, ageDays: r.ageDays },
      thresholds,
    );
    if (!now.escalate) return false;
    const prevAge = before.get(key(r));
    if (prevAge == null) return true;
    const was = evaluateReading({ ...r, ageDays: prevAge }, thresholds);
    return !was.escalate;
  });
  if (newly.length === 0) return 0;

  const recipients = await tx.user.findMany({
    where: { tenantId, status: "ACTIVE", roles: { has: "CAE" } },
    select: { id: true },
  });
  const body = newly
    .slice(0, 10)
    .map(
      (r) =>
        `${branchNames.get(r.branchId) ?? "Branch"}: ${getMetricDefinition(r.metricType).label}, oldest ${r.ageDays} days`,
    )
    .join("; ");
  await createInAppNotifications(
    tx,
    recipients.map((u) => ({
      tenantId,
      recipientId: u.id,
      type: "housekeeping.escalated",
      title: `Housekeeping escalation: ${newly.length} aged item${newly.length === 1 ? "" : "s"} (${monthPeriodLabel(newly[0].period)})`,
      body: newly.length > 10 ? `${body}; and ${newly.length - 10} more` : body,
      href: `/risk-mis/housekeeping?period=${newly[0].period}`,
    })),
  );
  return newly.length;
}

/** Record one branch's readings for a month (manual entry). */
export async function saveHousekeepingReadings(
  input: unknown,
): Promise<Result<{ saved: number; escalated: number }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const { session } = g;
  const tenantId = session.user.tenantId;

  const parsed = SaveHousekeepingSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { branchId, period, readings } = parsed.data;

  const rows: HousekeepingUpsert[] = [];
  for (const r of readings) {
    const empty = r.count == null && r.amount == null && r.ageDays == null;
    if (empty) continue; // a metric left blank is not recorded
    const problem = validateReadingInput({ ...r, period });
    if (problem) {
      return {
        success: false,
        error: `${getMetricDefinition(r.metricType).label}: ${problem}`,
      };
    }
    rows.push({
      branchId,
      period,
      metricType: r.metricType,
      count: r.count ?? null,
      amount: r.amount ?? null,
      ageDays: r.ageDays ?? null,
      remarks: r.remarks || null,
    });
  }
  if (rows.length === 0) {
    return { success: false, error: "Enter at least one value." };
  }

  try {
    const [thresholds, branches] = await Promise.all([
      getHousekeepingThresholdTable(tenantId),
      getHousekeepingBranches(tenantId),
    ]);
    const branchNames = new Map(
      branches.map((b) => [b.id, `${b.code} ${b.name}`]),
    );
    if (!branchNames.has(branchId)) {
      return { success: false, error: "Branch not found." };
    }
    const result = await withAuditedMutation(
      userActor(session),
      "housekeeping_metric.recorded",
      async (tx) => {
        const escalated = await notifyEscalations(
          tx,
          tenantId,
          rows,
          thresholds,
          branchNames,
        );
        const saved = await upsertHousekeepingReadings(tx, tenantId, rows);
        return { saved, escalated };
      },
    );
    revalidatePath("/risk-mis/housekeeping");
    return { success: true, data: result };
  } catch (error) {
    logger.error(
      { error, action: "save_housekeeping_readings", tenantId },
      "Failed to save housekeeping readings",
    );
    return { success: false, error: "Failed to save housekeeping readings." };
  }
}

/**
 * Import a CSV (branch_code, period, metric, count, amount, age_days,
 * remarks). All-or-nothing: any row error rejects the file and lists the
 * lines, so a half-imported month never exists.
 */
export async function importHousekeepingCsv(input: unknown): Promise<
  | {
      success: true;
      data: { imported: number; escalated: number };
    }
  | {
      success: false;
      error: string;
      lineErrors?: { line: number; message: string }[];
    }
> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const { session } = g;
  const tenantId = session.user.tenantId;

  const parsed = ImportHousekeepingCsvSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const [branches, thresholds] = await Promise.all([
      getHousekeepingBranches(tenantId),
      getHousekeepingThresholdTable(tenantId),
    ]);
    const byCode = new Map(branches.map((b) => [b.code, b]));
    const result = parseHousekeepingCsv(
      parsed.data.csv,
      new Set(byCode.keys()),
    );
    // Superseded-duplicate notices are informational; anything else blocks.
    const blocking = result.errors.filter(
      (e) => !e.message.startsWith("Superseded by line"),
    );
    if (blocking.length > 0) {
      return {
        success: false,
        error: `${blocking.length} row${blocking.length === 1 ? "" : "s"} could not be read. Nothing was imported.`,
        lineErrors: blocking.slice(0, 50),
      };
    }
    if (result.rows.length === 0) {
      return { success: false, error: "The file has no data rows." };
    }

    const rows: HousekeepingUpsert[] = result.rows.map((r) => ({
      branchId: byCode.get(r.branchCode)!.id,
      metricType: r.metricType,
      period: r.period,
      count: r.count,
      amount: r.amount,
      ageDays: r.ageDays,
      remarks: r.remarks,
    }));
    const branchNames = new Map(
      branches.map((b) => [b.id, `${b.code} ${b.name}`]),
    );
    const data = await withAuditedMutation(
      userActor(session),
      "housekeeping_metric.imported",
      async (tx) => {
        const escalated = await notifyEscalations(
          tx,
          tenantId,
          rows,
          thresholds,
          branchNames,
        );
        const imported = await upsertHousekeepingReadings(tx, tenantId, rows);
        return { imported, escalated };
      },
    );
    revalidatePath("/risk-mis/housekeeping");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "import_housekeeping_csv", tenantId },
      "Failed to import housekeeping CSV",
    );
    return { success: false, error: "Failed to import the file." };
  }
}

/** Set the bank's own amber/red threshold for one metric measure. */
export async function saveHousekeepingThreshold(
  input: unknown,
): Promise<Result<{ metricType: string; measure: string }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const { session } = g;
  const tenantId = session.user.tenantId;

  const parsed = HousekeepingThresholdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { metricType, measure, amber, red } = parsed.data;
  if (!isHousekeepingMeasure(measure)) {
    return { success: false, error: "Unknown measure." };
  }
  if (
    !getMetricDefinition(metricType).measures.some((m) => m.measure === measure)
  ) {
    return {
      success: false,
      error: `${getMetricDefinition(metricType).label} does not use this measure.`,
    };
  }
  const problem = validateThreshold(amber, red);
  if (problem) return { success: false, error: problem };

  try {
    await withAuditedMutation(
      userActor(session),
      "housekeeping_threshold.updated",
      (tx) =>
        upsertHousekeepingThreshold(tx, tenantId, session.user.id, {
          metricType,
          measure,
          amber,
          red,
        }),
    );
    revalidatePath("/risk-mis/housekeeping");
    return { success: true, data: { metricType, measure } };
  } catch (error) {
    logger.error(
      { error, action: "save_housekeeping_threshold", tenantId },
      "Failed to save housekeeping threshold",
    );
    return { success: false, error: "Failed to save the threshold." };
  }
}

/** Drop the bank's override; the engine default applies again. */
export async function resetHousekeepingThreshold(
  input: unknown,
): Promise<Result<{ metricType: string; measure: string }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const { session } = g;
  const tenantId = session.user.tenantId;

  const parsed = ResetHousekeepingThresholdSchema.safeParse(input);
  if (!parsed.success || !isHousekeepingMeasure(parsed.data.measure)) {
    return { success: false, error: "Invalid threshold." };
  }
  const { metricType, measure } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "housekeeping_threshold.reset",
      (tx) => deleteHousekeepingThreshold(tx, tenantId, metricType, measure),
    );
    revalidatePath("/risk-mis/housekeeping");
    return { success: true, data: { metricType, measure } };
  } catch (error) {
    logger.error(
      { error, action: "reset_housekeeping_threshold", tenantId },
      "Failed to reset housekeeping threshold",
    );
    return { success: false, error: "Failed to reset the threshold." };
  }
}
