import type { Client } from "pg";

/**
 * Run fixture SQL for one tenant as a system actor.
 *
 * Tenant, User and every module table on AUDITED_TABLES carry the audit
 * trigger, which reads the session GUCs and rejects a write with no tenant
 * context (AuditLog.tenantId is NOT NULL). Specs that change fixtures through
 * DATABASE_OWNER_URL set the GUCs here, inside one transaction, the way
 * tests/e2e/irac.spec.ts and data-requisition.spec.ts do. One transaction
 * carries one tenant: call this once per tenant.
 */
export async function withTenantAuditContext<T>(
  c: Client,
  tenantId: string,
  action: string,
  fn: () => Promise<T>,
): Promise<T> {
  await c.query("BEGIN");
  try {
    await c.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [
      tenantId,
    ]);
    await c.query(`SELECT set_config('app.current_action', $1, true)`, [
      action,
    ]);
    const result = await fn();
    await c.query("COMMIT");
    return result;
  } catch (err) {
    await c.query("ROLLBACK");
    throw err;
  }
}

/** The tenant a seeded user belongs to. */
export async function tenantIdOf(c: Client, email: string): Promise<string> {
  const { rows } = await c.query<{ tenantId: string }>(
    `SELECT "tenantId" FROM "User" WHERE email = $1`,
    [email],
  );
  if (rows.length === 0 || !rows[0].tenantId) {
    throw new Error(`No tenant for ${email}`);
  }
  return rows[0].tenantId;
}
