import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  hasPermission,
  type Permission,
  type Role as RoleType,
} from "@/lib/permissions";
import { rolesWithPermissionPure } from "@/lib/regulatory-recipients";

export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

export type RegulatorySession = Awaited<ReturnType<typeof getRequiredSession>>;

/**
 * Session, permission and module-flag gate shared by every regulatory hub
 * action. Returns the session, or the error result to hand back.
 */
export async function guardRegulatory(
  permission: Permission,
): Promise<
  { ok: true; session: RegulatorySession } | { ok: false; error: string }
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, permission)) {
    return { ok: false, error: "You do not have permission for this action." };
  }
  if (
    !(await isFeatureEnabled(session.user.tenantId, MODULE_FLAGS.regulatoryHub))
  ) {
    return {
      ok: false,
      error: "The Regulatory Hub module is not enabled for this bank.",
    };
  }
  return { ok: true, session };
}

/** Roles that hold `permission`, for picking notification recipients. */
export function rolesWithPermission(permission: Permission): RoleType[] {
  return rolesWithPermissionPure(permission);
}

/** Active users of the tenant holding any of `roles`. */
export async function activeUserIdsWithRoles(
  tx: Prisma.TransactionClient,
  tenantId: string,
  roles: RoleType[],
): Promise<string[]> {
  if (roles.length === 0) return [];
  const users = await tx.user.findMany({
    where: { tenantId, status: "ACTIVE", roles: { hasSome: roles } },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export function errorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  ) {
    return "A para with this source, reference and para number already exists.";
  }
  return error instanceof Error ? error.message : fallback;
}

export function paraTitle(row: {
  referenceNo: string;
  paraNo: string | null;
}): string {
  return row.paraNo ? `${row.referenceNo} para ${row.paraNo}` : row.referenceNo;
}
