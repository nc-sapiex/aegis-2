"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/permissions";
import { userActor } from "@/data-access/audited-mutation";
import { processRegulatoryEscalationForTenant } from "@/jobs/regulatory-escalation";
import { logger } from "@/lib/logger";
import {
  errorMessage,
  regulatoryModuleGate,
  FORBIDDEN,
  type ActionResult,
} from "./shared";

/**
 * Run the ageing-based escalation check now for the caller's bank. Each
 * para is escalated at most once per level; repeated runs are harmless.
 */
export async function runRegulatoryEscalation(): Promise<
  ActionResult<{ escalated: number; notifications: number }>
> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  try {
    const result = await processRegulatoryEscalationForTenant(
      tenantId,
      new Date(),
      userActor(session),
    );
    revalidatePath("/regulatory");
    return { success: true, data: result };
  } catch (error) {
    logger.error({ error, tenantId }, "runRegulatoryEscalation failed");
    return {
      success: false,
      error: errorMessage(error, "Could not run the escalation check."),
    };
  }
}
