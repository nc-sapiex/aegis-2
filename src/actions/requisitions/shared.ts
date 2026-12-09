import "server-only";
import { revalidatePath } from "next/cache";
import { prismaForTenant } from "@/data-access/prisma";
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
