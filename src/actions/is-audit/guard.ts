import "server-only";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import type { Role } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";

type Session = Awaited<ReturnType<typeof getRequiredSession>>;

export type GuardResult =
  { ok: true; session: Session } | { ok: false; error: string };

/**
 * Write guard for every M18 action. The caller passes its permission check
 * (`(roles) => hasPermission(roles, "is_audit:manage")`) so each action file
 * states the permission it needs; the module flag is checked after it.
 */
export async function guardIsAudit(
  isAllowed: (roles: Role[]) => boolean,
): Promise<GuardResult> {
  const session = await getRequiredSession();
  if (!isAllowed(session.user.roles)) {
    return {
      ok: false,
      error: "You do not have permission to change IS audit records.",
    };
  }
  if (!(await isFeatureEnabled(session.user.tenantId, MODULE_FLAGS.isAudit))) {
    return {
      ok: false,
      error: "The IS audit module is not enabled for this bank.",
    };
  }
  return { ok: true, session };
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === "P2002";
}
