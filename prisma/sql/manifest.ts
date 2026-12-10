/**
 * Database objects that live outside Prisma's schema, in apply order.
 *
 * `prisma db push` creates tables and indexes from schema.prisma and nothing
 * else. Triggers, views, functions, CHECK constraints and composite foreign
 * keys come from here. `pnpm db:bootstrap` applies them; `pnpm db:verify`
 * asserts they landed.
 *
 * Order matters: the audit trigger function must exist before any trigger
 * references it.
 */
import { RLS_TABLES } from "./rls-tables";
export { RLS_TABLES };

export const SQL_MANIFEST = [
  "prisma/sql/010_audit_trigger_function.sql",
  "prisma/sql/020_attach_audit_triggers.sql",
  "prisma/sql/030_dashboard_views.sql",
  "prisma/sql/040_rbia_db_guards.sql",
  "prisma/sql/050_observation_indexes.sql",
  "prisma/sql/060_tenant_composite_fks.sql",
  "prisma/sql/070_rls_policies.sql",
  "prisma/sql/080_rbia_branch_required.sql",
  // After 010: its backfill UPDATEs AuditLog, which these rules would swallow.
  "prisma/sql/090_audit_log_immutability.sql",
] as const;

/**
 * Tables carrying `audit_trigger`. Must equal `AUDITED_TABLES` in
 * `src/lib/audit-triggers.ts` and the array in `020_attach_audit_triggers.sql`:
 * the discipline test reads the first, `db:bootstrap` applies the second, and
 * `db:verify` checks this one. A table missing from any of the three is a table
 * whose unattributed writes pass CI and fail in production.
 */
const AUDIT_TRIGGER_TABLES = [
  "Tenant",
  "User",
  "Branch",
  "AuditArea",
  "AuditPlan",
  "AuditEngagement",
  "Observation",
  "ObservationTimeline",
  "Evidence",
  "ComplianceRequirement",
  "UserBranchAssignment",
  "AuditeeResponse",
  "NotificationQueue",
  "EmailLog",
  "NotificationPreference",
  "BoardReport",
  // RBIA/GRC scoring surface — the regulated change-history. Every write path
  // already sets session context, so the trigger fires cleanly.
  "ActionPoint",
  "RamAssessment",
  "RamAssessmentScore",
  "BranchRbiaScore",
  // Remaining scoring tables; their write paths now set session context.
  "ExaminationResponse",
  "EngagementSectionNa",
  "AccountExamResponse",
  "PopulationRecord",
  "ContentPackInstall",
  // Core-cycle gaps (2026-12-09)
  "AnnualAuditPlan",
  "DataRequisition",
  "DataRequisitionItem",
] as const;

export interface RequiredObjects {
  functions: readonly string[];
  views: readonly string[];
  triggers: readonly string[];
  constraints: readonly string[];
  policies: readonly string[]; // tables that must have policy tenant_isolation
  rules: readonly string[]; // enabled rules on AuditLog
}

export const REQUIRED_OBJECTS: RequiredObjects = {
  functions: [
    "audit_trigger_function",
    "audit_chain_insert",
    "audit_chain_field",
    "audit_chain_row_hash",
    "prevent_frozen_score_update",
    "fn_extract_fiscal_year",
    "fn_dashboard_health_score",
  ],
  views: [
    "v_compliance_summary",
    "v_observation_aging",
    "v_observation_severity",
    "v_audit_coverage_branch",
    "v_auditor_workload",
  ],
  triggers: AUDIT_TRIGGER_TABLES,
  constraints: [
    "examination_node_path_ends_with_code",
    "engagement_plan_same_tenant",
    "engagement_branch_same_tenant",
    "engagement_area_same_tenant",
    "team_member_engagement_same_tenant",
    "rbia_requires_branch",
  ],
  policies: RLS_TABLES,
  rules: ["audit_log_no_update", "audit_log_no_delete"],
};
