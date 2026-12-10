"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { saveRegulatoryMetrics as saveRows } from "@/data-access/risk-mis";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";
import {
  getRiskMetric,
  parseQuarterParam,
  validateRiskMetricValue,
} from "@/lib/risk-mis-engine";
import { SaveRegulatoryMetricsSchema } from "./schemas";

/**
 * Save one quarter's RMC/Board risk inputs (CRAR, NPA ratios, concentration
 * ratios, ...). A null value clears that metric for the quarter.
 */
export async function saveRegulatoryMetrics(
  input: unknown,
): Promise<
  | { success: true; data: { saved: number; cleared: number } }
  | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "risk_mis:manage")) {
    return {
      success: false,
      error: "You do not have permission to enter risk MIS figures.",
    };
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.riskMis))) {
    return { success: false, error: "The Risk MIS module is not enabled." };
  }

  const parsed = SaveRegulatoryMetricsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const quarter = parseQuarterParam(parsed.data.quarter);
  if (!quarter) return { success: false, error: "Invalid quarter." };

  const seen = new Set<string>();
  for (const e of parsed.data.entries) {
    if (seen.has(e.metricKey)) {
      return { success: false, error: `Duplicate metric ${e.metricKey}.` };
    }
    seen.add(e.metricKey);
    const def = getRiskMetric(e.metricKey);
    if (!def)
      return { success: false, error: `Unknown metric ${e.metricKey}.` };
    if (e.value !== null) {
      const problem = validateRiskMetricValue(e.metricKey, e.value);
      if (problem) return { success: false, error: problem };
    }
  }

  try {
    const data = await withAuditedMutation(
      userActor(session),
      "regulatory_metric.recorded",
      (tx) =>
        saveRows(
          tx,
          tenantId,
          session.user.id,
          quarter,
          parsed.data.entries.map((e) => ({
            metricKey: e.metricKey,
            value: e.value,
            remarks: e.remarks || null,
          })),
        ),
    );
    revalidatePath("/risk-mis/dashboards");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "save_regulatory_metrics", tenantId },
      "Failed to save regulatory metrics",
    );
    return { success: false, error: "Failed to save the figures." };
  }
}
