import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Row locks for status machines whose moves must not interleave.
 *
 * Each helper takes the `tx` handed out by withAuditedMutation (never a
 * client of its own: a second connection would not hold the lock for this
 * transaction) and runs `SELECT ... FOR UPDATE` on one row. A second
 * transaction locking the same row waits until the first commits or rolls
 * back, then reads the committed state. Callers lock first, then re-read the
 * row and check its status: under READ COMMITTED (Prisma's default for
 * interactive transactions) every statement after the lock sees the winner's
 * committed write.
 *
 * The table name cannot be a bind parameter, so there is one literal query
 * per table; each carries its tenantId predicate (tenant-isolation test) on
 * top of RLS. Returns false when the row is not this tenant's or does not
 * exist; callers map that to their own "not found" refusal.
 */

export async function lockAnnualAuditPlan(
  tx: Prisma.TransactionClient,
  tenantId: string,
  annualPlanId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "AnnualAuditPlan"
    WHERE id = ${annualPlanId}::uuid AND "tenantId" = ${tenantId}::uuid
    FOR UPDATE
  `;
  return rows.length === 1;
}

export async function lockQaAssessmentCycle(
  tx: Prisma.TransactionClient,
  tenantId: string,
  cycleId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "QaAssessmentCycle"
    WHERE id = ${cycleId}::uuid AND "tenantId" = ${tenantId}::uuid
    FOR UPDATE
  `;
  return rows.length === 1;
}

/**
 * Locks every AuditModule row of the tenant, in id order, so module on/off
 * changes (toggleModule, pack install and uninstall) run one at a time and
 * each checks the replacement invariant against committed state
 * (src/lib/module-replacement.ts). A module inserted by a concurrent install
 * is not locked, but that install took this lock first, so a toggle waiting
 * here reads it once the install commits.
 */
export async function lockTenantModules(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "AuditModule"
    WHERE "tenantId" = ${tenantId}::uuid
    ORDER BY id
    FOR UPDATE
  `;
}
