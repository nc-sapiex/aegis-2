"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { userActor } from "@/data-access/audited-mutation";
import {
  executeCaRuleRun,
  type RuleRunOutcome,
} from "@/data-access/continuous-auditing-runner";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { continuousAuditingEnabled, MODULE_OFF_ERROR } from "./guard";

/** Run every active rule now against the latest upload of each domain. */
export async function runCaRulesNow(): Promise<
  { success: true; data: RuleRunOutcome } | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "ca:manage")) {
    return {
      success: false,
      error: "You do not have permission to run rules.",
    };
  }
  if (!(await continuousAuditingEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }
  try {
    const data = await executeCaRuleRun(userActor(session), "MANUAL");
    revalidatePath("/continuous-auditing", "layout");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "ca_run_rules", tenantId },
      "Continuous auditing run failed",
    );
    return { success: false, error: "The rule run failed. Please try again." };
  }
}
