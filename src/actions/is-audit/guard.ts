import "server-only";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { hasPermission, type Permission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";

type Session = Awaited<ReturnType<typeof getRequiredSession>>;

export type GuardResult =
  { ok: true; session: Session } | { ok: false; error: string };

/**
 * Write guard for every M18 action: the permission (is_audit:manage unless
 * stated), then the module flag for the session's tenant.
 */
export async function guardIsAudit(
  permissions: Permission[] = ["is_audit:manage"],
): Promise<GuardResult> {
  const session = await getRequiredSession();
  if (!permissions.every((p) => hasPermission(session.user.roles, p))) {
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
