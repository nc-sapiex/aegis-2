-- prisma/sql/095_append_only_tables.sql
--
-- Append-only tables, modelled on 090_audit_log_immutability.sql. Each table
-- below gets two rules that turn every UPDATE and DELETE into a no-op for
-- every role, the owner included; INSERT is untouched. A superuser can still
-- DISABLE RULE, and db:verify reports a disabled rule as missing.
--
-- IracRun, IracPosition, IracException: SDD NFR p.72, "immutable logs for
-- IRAC engine inputs/outputs". A run is written once, in one transaction
-- (src/actions/irac/run-irac.ts); src/lib/__tests__/irac-immutability.test.ts
-- keeps application code from calling an update or delete verb on them.
--
-- ConcurrentAuditEscalation: the serious-irregularity escalation record of
-- M15 (src/actions/concurrent-audit/workbench.ts only ever creates one).
--
-- A rule also rewrites the cascaded DELETE a Tenant delete issues, and
-- Postgres rejects an RI query a rule rewrote, so deleting a tenant that has
-- rows here fails instead of orphaning them. TRUNCATE ignores rules:
-- prisma/seed.ts truncates these tables before its tenant wipe, and the
-- integration harness truncates every table.
--
-- Rule names are <lower-cased table>_no_update / _no_delete, the same names
-- APPEND_ONLY_TABLES in prisma/sql/manifest.ts derives for db:verify.
-- Idempotent: safe to re-run.

DO $$
DECLARE
  t TEXT;
  append_only TEXT[] := ARRAY[
    'IracRun', 'IracPosition', 'IracException', 'ConcurrentAuditEscalation'
  ];
BEGIN
  FOREACH t IN ARRAY append_only LOOP
    EXECUTE format('DROP RULE IF EXISTS %I ON %I', lower(t) || '_no_update', t);
    EXECUTE format(
      'CREATE RULE %I AS ON UPDATE TO %I DO INSTEAD NOTHING',
      lower(t) || '_no_update', t
    );
    EXECUTE format('DROP RULE IF EXISTS %I ON %I', lower(t) || '_no_delete', t);
    EXECUTE format(
      'CREATE RULE %I AS ON DELETE TO %I DO INSTEAD NOTHING',
      lower(t) || '_no_delete', t
    );
  END LOOP;
END
$$;
