import "server-only";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";

/**
 * Module-flag check every continuous-auditing action makes after its
 * permission check (shared rule 1: actions check isFeatureEnabled before any
 * write). Not a server action itself.
 */
export async function continuousAuditingEnabled(
  tenantId: string,
): Promise<boolean> {
  return isFeatureEnabled(tenantId, MODULE_FLAGS.continuousAuditing);
}

export const MODULE_OFF_ERROR =
  "Continuous auditing is not enabled for this bank.";
