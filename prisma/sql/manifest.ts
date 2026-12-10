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
  // Same rule technique as 090, for the append-only module tables below.
  "prisma/sql/095_append_only_tables.sql",
] as const;

/**
 * Tables made append-only by 095_append_only_tables.sql: rules turn UPDATE and
 * DELETE into no-ops, INSERT is allowed. Must match the array in that file.
 */
export const APPEND_ONLY_TABLES = [
  "IracRun",
  "IracPosition",
  "IracException",
  "ConcurrentAuditEscalation",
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
  // SDD module wave: M12, M9, M19, M18, M16 (writes use withAuditedMutation)
  "Issue",
  "ActionPlan",
  "ActionPlanMilestone",
  "ControlLibrary",
  "TestProcedure",
  "WorkProgramItem",
  "RegulatoryObservation",
  "RegulatoryParaAction",
  "RegulatoryAtrEvent",
  "ApplicationInventory",
  "VendorRiskAssessment",
  "IsAuditChecklist",
  "IsDrDrill",
  "IracImport",
  "IracLoanRecord",
  "IracRun",
  "IracPosition",
  "IracException",
  // SDD module wave: M8 risk register, M14 audit universe
  "RiskRegister",
  "KeyRiskIndicator",
  "RiskAuditLinkage",
  "AuditUniverseEntity",
  "AuditUniverseCoverage",
  // SDD module wave: M13 quality
  "QaAssessmentCycle",
  "QaSelfAssessment",
  "QaImprovementAction",
  // SDD module wave: M15 concurrent audit
  "ConcurrentAuditTemplate",
  "ConcurrentAuditAssignment",
  "ConcurrentAuditPeriod",
  "ConcurrentAuditEntry",
  "ConcurrentAuditEscalation",
  // SDD module wave: M17 treasury, inter-bank exposure
  "InvestmentRecord",
  "TreasuryLimitConfig",
  "TreasuryBalanceFigure",
  "ApprovedBroker",
  "TreasuryDeal",
  "TreasuryReconciliation",
  "TreasuryReconciliationLine",
  "TreasuryCertification",
  "TreasuryBreachNote",
  "InterbankCounterparty",
  "InterbankExposure",
  // SDD module wave: housekeeping KPIs, risk MIS
  "HousekeepingMetric",
  "HousekeepingThreshold",
  "RegulatoryMetric",
  // SDD module wave: M20 governance
  "Committee",
  "CommitteeMember",
  "CommitteeMeeting",
  "PolicyDocument",
  "CommitteeDecision",
  "CommitteeActionItem",
  "BoardReviewItem",
  "BoardReviewCompletion",
  "PolicyVersion",
  // SDD module wave: M10 continuous auditing (not CaDataRow, bulk rows)
  "CaDataUpload",
  "CaRule",
  "CaRuleRun",
  "DataException",
] as const;

export interface RequiredObjects {
  functions: readonly string[];
  views: readonly string[];
  triggers: readonly string[];
  constraints: readonly string[];
  policies: readonly string[]; // tables that must have policy tenant_isolation
  rules: readonly { table: string; rule: string }[]; // must exist, enabled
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
  rules: [
    // 090
    { table: "AuditLog", rule: "audit_log_no_update" },
    { table: "AuditLog", rule: "audit_log_no_delete" },
    // 095: <lower-cased table>_no_update / _no_delete
    ...APPEND_ONLY_TABLES.flatMap((table) => [
      { table, rule: `${table.toLowerCase()}_no_update` },
      { table, rule: `${table.toLowerCase()}_no_delete` },
    ]),
  ],
};
