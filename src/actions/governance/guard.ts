import "server-only";
import type { z } from "zod";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";

/**
 * Shared result helpers for the governance actions. Not an action entry
 * point (no "use server"); every action file still calls hasPermission()
 * itself before anything else.
 */

export type Failure = { success: false; error: string };

export function denied(): Failure {
  return {
    success: false,
    error: "You do not have permission to change governance records.",
  };
}

/** Failure when the governance module is off for the tenant, else null. */
export async function moduleOff(tenantId: string): Promise<Failure | null> {
  return (await isFeatureEnabled(tenantId, MODULE_FLAGS.governance))
    ? null
    : {
        success: false,
        error: "The governance module is not enabled for this bank.",
      };
}

export function invalid(error: z.ZodError): Failure {
  return {
    success: false,
    error: error.issues[0]?.message ?? "Check the form.",
  };
}

/** Domain refusal raised inside a transaction, shown to the user as-is. */
export class GovernanceError extends Error {}

export function failure(action: string, error: unknown): Failure {
  if (error instanceof GovernanceError) {
    return { success: false, error: error.message };
  }
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  ) {
    return { success: false, error: "That record already exists." };
  }
  logger.error({ action, error }, "governance action failed");
  return { success: false, error: "Could not save. Try again." };
}
