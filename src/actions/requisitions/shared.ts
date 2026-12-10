import "server-only";
import { revalidatePath } from "next/cache";
import { prismaForTenant } from "@/data-access/prisma";
import {
  requireTeamMembership,
  type GuardResult,
} from "@/data-access/access-guards";
import type { AuthSession as Session } from "@/lib/auth";
import type { Prisma } from "@/generated/prisma/client";
import { logger } from "@/lib/logger";
import { RequisitionError } from "./schemas";

/**
 * Helpers shared by the requisition actions. No "use server": nothing here is
 * an action entry point, so nothing here is callable from the client.
 */

export function auditorHref(engagementId: string): string {
  return `/audit-execution/${engagementId}/rbia/requisition`;
}

/** The bell builds this same path; keep the two in step. */
export function branchHref(requisitionId: string): string {
  return `/auditee/requisitions/${requisitionId}`;
}

export function revalidateRequisition(
  engagementId: string,
  requisitionId: string,
) {
  revalidatePath(auditorHref(engagementId));
  revalidatePath("/auditee/requisitions");
  revalidatePath(branchHref(requisitionId));
}

/**
 * An item with the requisition and engagement it belongs to, for the guards
 * that must run before the audited transaction opens (branch assignment reads
 * through prismaForTenant, which must not run inside withAuditedMutation).
 */
export async function loadItemContext(session: Session, itemId: string) {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  return db.dataRequisitionItem.findFirst({
    where: { id: itemId, tenantId },
    select: {
      id: true,
      title: true,
      status: true,
      requisition: {
        select: {
          id: true,
          status: true,
          sentById: true,
          engagementId: true,
          engagement: {
            select: {
              branchId: true,
              branch: { select: { name: true } },
            },
          },
        },
      },
    },
  });
}

export async function loadRequisitionContext(
  session: Session,
  requisitionId: string,
) {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  return db.dataRequisition.findFirst({
    where: { id: requisitionId, tenantId },
    select: {
      id: true,
      status: true,
      engagementId: true,
      engagement: {
        select: { branchId: true, branch: { select: { name: true } } },
      },
    },
  });
}

/**
 * Turn a caught error into the action's failure result. RequisitionError
 * carries a message written for the user; anything else is logged and
 * replaced with a generic one.
 */
export function failure(
  error: unknown,
  action: string,
  context: Record<string, unknown>,
  fallback: string,
): { success: false; error: string } {
  if (error instanceof RequisitionError) {
    return { success: false, error: error.message };
  }
  logger.error({ error, action, ...context }, fallback);
  return { success: false, error: fallback };
}

/**
 * Active Branch Heads assigned to the branch, read on the audited
 * transaction's own client (which carries the tenant GUC). The actor is left
 * out: nobody is notified of their own action.
 */
export async function branchHeadIds(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string | null,
  actorId: string,
): Promise<string[]> {
  if (!branchId) return [];
  const users = await tx.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      roles: { has: "BRANCH_HEAD" },
      branchAssignments: { some: { branchId, tenantId } },
    },
    select: { id: true },
  });
  return users.map((u) => u.id).filter((id) => id !== actorId);
}

/**
 * Tenant-wide oversight roles. They are not enrolled on each engagement's
 * team, so engagement scope is not asked of them (the same treatment
 * countersignBhCertificate gives AUDIT_MANAGER).
 */
export function isTenantWideAuditRole(roles: readonly string[]): boolean {
  return roles.includes("CAE") || roles.includes("AUDIT_MANAGER");
}

/**
 * Engagement scope for requisition:manage. A LEAD_AUDITOR manages only the
 * requisitions of engagements whose audit team they are on. Runs before the
 * audited transaction: the guard reads through prismaForTenant.
 */
export async function requireEngagementScope(
  session: Session,
  engagementId: string,
): Promise<GuardResult> {
  if (isTenantWideAuditRole(session.user.roles)) return { ok: true };
  return requireTeamMembership(
    { userId: session.user.id, tenantId: session.user.tenantId },
    engagementId,
  );
}
