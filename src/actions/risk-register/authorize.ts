import "server-only";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";

/**
 * Shared guard for the risk register and audit universe actions (one flag,
 * MODULE_FLAGS.riskRegister, covers M8 and M14). Each action checks
 * hasPermission itself, then the module flag here, before any read or write.
 */

export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

/** A refusal with a message safe to show the user. */
export class ActionRefusal extends Error {}

export const FORBIDDEN = "You do not have permission to do this.";

/**
 * The module-flag half of the guard. Call after the action's own
 * hasPermission check; returns the refusal message, or null when enabled.
 */
export async function moduleDisabledError(
  tenantId: string,
): Promise<string | null> {
  return (await isFeatureEnabled(tenantId, MODULE_FLAGS.riskRegister))
    ? null
    : "The risk register module is not enabled for this bank.";
}

/** "2026-12-09" → midnight UTC. */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
