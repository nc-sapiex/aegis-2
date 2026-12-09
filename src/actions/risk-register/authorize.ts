import "server-only";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { hasPermission, type Permission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";

/**
 * Shared guard for the risk register and audit universe actions (one flag,
 * MODULE_FLAGS.riskRegister, covers M8 and M14). Permission first, then the
 * module flag, before any read or write.
 */

export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

/** A refusal with a message safe to show the user. */
export class ActionRefusal extends Error {}

type Session = Awaited<ReturnType<typeof getRequiredSession>>;

export async function authorizeModuleAction(
  permission: Permission,
): Promise<{ ok: true; session: Session } | { ok: false; error: string }> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, permission)) {
    return { ok: false, error: "You do not have permission to do this." };
  }
  if (
    !(await isFeatureEnabled(session.user.tenantId, MODULE_FLAGS.riskRegister))
  ) {
    return {
      ok: false,
      error: "The risk register module is not enabled for this bank.",
    };
  }
  return { ok: true, session };
}

/** "2026-12-09" → midnight UTC. */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
