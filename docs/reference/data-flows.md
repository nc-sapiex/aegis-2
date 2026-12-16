# Data Flows

> **Generated file — do not edit by hand.**
> Produced by `scripts/generate-reference-docs.mjs` from `prisma/schema.prisma`
> and the `src/` tree. Regenerate with `pnpm docs:reference`.
>
> Source commit: `f53f998` (sapiex/confident-cerf-nx5da4)

Which processes read and write which tables.

Derived by static analysis: each module is scanned for `prisma.<model>`,
`tx.<model>` and `db.<model>` accesses. This captures direct database access.
A module reaching a table indirectly — through a helper in `src/data-access/` —
is **not** shown here, so treat this as a map of direct access, not a complete
reachability graph.

## Process → table map

| Domain | Modules | Tables touched directly |
|---|---|---|
| `(root)` | 8 | `Account`, `AuditeeResponse`, `Evidence`, `Observation`, `ObservationTimeline`, `Tenant`, `User` |
| `account-examination` | 1 | `AccountExamResponse`, `AuditEngagement`, `ExaminationQuestion`, `PopulationRecord` |
| `admin` | 5 | `AuditCalendar`, `Branch`, `ReportTemplate`, `Zone` |
| `ai-insights` | 1 | — |
| `audit-execution` | 6 | `AuditEngagement`, `AuditModule`, `AuditTeamMember`, `Branch`, `CashCheck`, `EngagementModule` |
| `audit-plans` | 8 | `AnnualAuditPlan`, `AuditEngagement`, `AuditPlan`, `Branch`, `User` |
| `audit-universe` | 2 | `AuditUniverseCoverage`, `AuditUniverseEntity`, `Branch` |
| `compliance` | 5 | `BoardReport`, `ComplianceItem`, `NotificationQueue`, `User` |
| `concurrent-audit` | 3 | `Branch`, `ConcurrentAuditAssignment`, `ConcurrentAuditEntry`, `ConcurrentAuditEscalation`, `ConcurrentAuditPeriod`, `ConcurrentAuditTemplate`, `Observation`, `User` |
| `continuous-auditing` | 6 | `AuditEngagement`, `AuditModule`, `CaRule`, `DataException`, `Observation`, `ObservationTimeline`, `User` |
| `control-library` | 3 | `AuditArea`, `AuditEngagement`, `AuditModule`, `AuditTeamMember`, `ControlLibrary`, `Observation`, `ObservationTimeline`, `RiskRegister`, `TestProcedure`, `WorkProgramItem` |
| `examination-questions` | 1 | `ExaminationQuestion` |
| `governance` | 5 | `BoardReviewCompletion`, `BoardReviewItem`, `Committee`, `CommitteeActionItem`, `CommitteeDecision`, `CommitteeMeeting`, `CommitteeMember`, `PolicyDocument`, `PolicyVersion`, `User` |
| `irac` | 3 | `IracException`, `IracImport`, `IracLoanRecord`, `IracPosition`, `IracRun`, `Tenant` |
| `is-audit` | 5 | `ApplicationInventory`, `AuditEngagement`, `AuditModule`, `IsAuditChecklist`, `IsDrDrill`, `Observation`, `ObservationTimeline`, `VendorRiskAssessment` |
| `issues` | 3 | `ActionPlan`, `ActionPlanMilestone`, `Issue`, `Observation`, `User` |
| `loan-portfolio` | 3 | `AuditEngagement`, `AuditModule`, `PopulationRecord` |
| `module-admin` | 8 | `AuditModule`, `ExaminationNode` |
| `notifications` | 1 | — |
| `observations` | 3 | `ComplianceItem`, `Observation`, `ObservationTimeline` |
| `quality` | 5 | `QaAssessmentCycle`, `QaImprovementAction`, `QaSelfAssessment`, `User` |
| `ram` | 4 | `Branch`, `RamAssessment`, `RamAssessmentScore`, `RamParameterConfig` |
| `rbia` | 8 | `ActionPoint`, `AuditEngagement`, `AuditModule`, `BmResponseBatch`, `BranchRbiaScore`, `EngagementMeeting`, `EngagementModule`, `EngagementSectionNa`, `EngagementStatement`, `Evidence`, `ExaminationNode`, `ExaminationResponse`, `Observation` |
| `regulatory` | 5 | `Branch`, `ComplianceItem`, `Observation`, `RegulatoryAtrEvent`, `RegulatoryObservation`, `RegulatoryParaAction`, `User` |
| `repeat-findings` | 2 | `Observation`, `ObservationTimeline` |
| `reports` | 3 | `AuditEngagement`, `BoardReport`, `ReportTemplate` |
| `requisitions` | 9 | `AuditEngagement`, `DataRequisition`, `DataRequisitionItem`, `Evidence`, `User` |
| `risk-mis` | 2 | `HousekeepingMetric`, `User` |
| `risk-register` | 4 | `AuditEngagement`, `AuditUniverseEntity`, `KeyRiskIndicator`, `RiskAuditLinkage`, `RiskRegister`, `User` |
| `sampling` | 2 | `PopulationRecord`, `SamplingConfig` |
| `treasury` | 7 | `ApprovedBroker`, `InterbankCounterparty`, `InterbankExposure`, `InvestmentRecord`, `TreasuryBalanceFigure`, `TreasuryBreachNote`, `TreasuryCertification`, `TreasuryDeal`, `TreasuryLimitConfig`, `TreasuryReconciliation`, `TreasuryReconciliationLine`, `User` |

## Background jobs

| Job | Audited | Tables touched directly |
|---|---|---|
| `ca-rule-run` | — | — |
| `compliance-escalation` | — | — |
| `deadline-reminder` | yes | `NotificationQueue`, `Observation` |
| `generate-board-report` | — | — |
| `governance-reminders` | yes | `BoardReviewCompletion`, `BoardReviewItem`, `CommitteeActionItem`, `InAppNotification`, `PolicyDocument`, `User` |
| `issue-milestone-overdue` | yes | `ActionPlanMilestone` |
| `notification-processor` | — | — |
| `overdue-escalation` | yes | `NotificationQueue`, `Observation`, `User` |
| `purge-read-notifications` | — | — |
| `rbia-overdue-escalation` | yes | `BmResponseBatch`, `NotificationQueue`, `User` |
| `regulatory-escalation` | yes | `RegulatoryObservation`, `User` |
| `snapshot-metrics` | — | `DashboardSnapshot` |
| `verify-audit-chain` | yes | `AuditChainHead`, `AuditChainVerification`, `NotificationQueue`, `User` |
| `weekly-digest` | yes | `NotificationQueue`, `Observation`, `User` |

## Most widely accessed tables

Tables reached from the greatest number of domains — the ones where a schema change carries the widest blast radius.

| Table | Domains | Reached from |
|---|---|---|
| `User` | 14 | `(root)`, `audit-plans`, `compliance`, `concurrent-audit`, `continuous-auditing`, `governance`, `issues`, `jobs`, `quality`, `regulatory`, `requisitions`, `risk-mis`, `risk-register`, `treasury` |
| `AuditEngagement` | 11 | `account-examination`, `audit-execution`, `audit-plans`, `continuous-auditing`, `control-library`, `is-audit`, `loan-portfolio`, `rbia`, `reports`, `requisitions`, `risk-register` |
| `Observation` | 11 | `(root)`, `concurrent-audit`, `continuous-auditing`, `control-library`, `is-audit`, `issues`, `jobs`, `observations`, `rbia`, `regulatory`, `repeat-findings` |
| `Branch` | 7 | `admin`, `audit-execution`, `audit-plans`, `audit-universe`, `concurrent-audit`, `ram`, `regulatory` |
| `AuditModule` | 7 | `audit-execution`, `continuous-auditing`, `control-library`, `is-audit`, `loan-portfolio`, `module-admin`, `rbia` |
| `ObservationTimeline` | 6 | `(root)`, `continuous-auditing`, `control-library`, `is-audit`, `observations`, `repeat-findings` |
| `PopulationRecord` | 3 | `account-examination`, `loan-portfolio`, `sampling` |
| `Evidence` | 3 | `(root)`, `rbia`, `requisitions` |
| `ComplianceItem` | 3 | `compliance`, `observations`, `regulatory` |
| `ExaminationQuestion` | 2 | `account-examination`, `examination-questions` |
| `ReportTemplate` | 2 | `admin`, `reports` |
| `AuditTeamMember` | 2 | `audit-execution`, `control-library` |
| `EngagementModule` | 2 | `audit-execution`, `rbia` |
| `AuditUniverseEntity` | 2 | `audit-universe`, `risk-register` |
| `BoardReport` | 2 | `compliance`, `reports` |

### Domain access graph

Domains that reach the most-shared tables. Edges mean direct Prisma access in that domain's modules; not every path a page can take.

```mermaid
flowchart LR
    subgraph hubs [Shared tables]
        T_User["User"]
        T_AuditEngagement["AuditEngagement"]
        T_Observation["Observation"]
        T_Branch["Branch"]
        T_AuditModule["AuditModule"]
        T_ObservationTimeline["ObservationTimeline"]
    end
    D__root_["(root)"]
    D__root_ --> T_User
    D_audit_plans["audit-plans"]
    D_audit_plans --> T_User
    D_compliance["compliance"]
    D_compliance --> T_User
    D_concurrent_audit["concurrent-audit"]
    D_concurrent_audit --> T_User
    D_continuous_auditing["continuous-auditing"]
    D_continuous_auditing --> T_User
    D_governance["governance"]
    D_governance --> T_User
    D_issues["issues"]
    D_issues --> T_User
    D_jobs["jobs"]
    D_jobs --> T_User
    D_quality["quality"]
    D_quality --> T_User
    D_regulatory["regulatory"]
    D_regulatory --> T_User
    D_requisitions["requisitions"]
    D_requisitions --> T_User
    D_risk_mis["risk-mis"]
    D_risk_mis --> T_User
    D_risk_register["risk-register"]
    D_risk_register --> T_User
    D_treasury["treasury"]
    D_treasury --> T_User
    D_account_examination["account-examination"]
    D_account_examination --> T_AuditEngagement
    D_audit_execution["audit-execution"]
    D_audit_execution --> T_AuditEngagement
    D_audit_plans --> T_AuditEngagement
    D_continuous_auditing --> T_AuditEngagement
    D_control_library["control-library"]
    D_control_library --> T_AuditEngagement
    D_is_audit["is-audit"]
    D_is_audit --> T_AuditEngagement
    D_loan_portfolio["loan-portfolio"]
    D_loan_portfolio --> T_AuditEngagement
    D_rbia["rbia"]
    D_rbia --> T_AuditEngagement
    D_reports["reports"]
    D_reports --> T_AuditEngagement
    D_requisitions --> T_AuditEngagement
    D_risk_register --> T_AuditEngagement
    D__root_ --> T_Observation
    D_concurrent_audit --> T_Observation
    D_continuous_auditing --> T_Observation
    D_control_library --> T_Observation
    D_is_audit --> T_Observation
    D_issues --> T_Observation
    D_jobs --> T_Observation
    D_observations["observations"]
    D_observations --> T_Observation
    D_rbia --> T_Observation
    D_regulatory --> T_Observation
    D_repeat_findings["repeat-findings"]
    D_repeat_findings --> T_Observation
    D_admin["admin"]
    D_admin --> T_Branch
    D_audit_execution --> T_Branch
    D_audit_plans --> T_Branch
    D_audit_universe["audit-universe"]
    D_audit_universe --> T_Branch
    D_concurrent_audit --> T_Branch
    D_ram["ram"]
    D_ram --> T_Branch
    D_regulatory --> T_Branch
    D_audit_execution --> T_AuditModule
    D_continuous_auditing --> T_AuditModule
    D_control_library --> T_AuditModule
    D_is_audit --> T_AuditModule
    D_loan_portfolio --> T_AuditModule
    D_module_admin["module-admin"]
    D_module_admin --> T_AuditModule
    D_rbia --> T_AuditModule
    D__root_ --> T_ObservationTimeline
    D_continuous_auditing --> T_ObservationTimeline
    D_control_library --> T_ObservationTimeline
    D_is_audit --> T_ObservationTimeline
    D_observations --> T_ObservationTimeline
    D_repeat_findings --> T_ObservationTimeline
```

## The observation lifecycle

The central workflow, and the tables each transition writes.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: auditor creates
    DRAFT --> SUBMITTED: submit for review
    SUBMITTED --> REVIEWED: manager reviews
    REVIEWED --> ISSUED: issue to branch
    ISSUED --> RESPONSE: branch responds
    RESPONSE --> COMPLIANCE: compliance tracking
    COMPLIANCE --> CLOSED: close (CAE for HIGH/CRITICAL)
    CLOSED --> [*]
```

Every transition writes `Observation`, appends to `ObservationTimeline`, and — because both carry the audit trigger — inserts a row into `AuditLog`.

## The audited write path

How a mutation reaches the audit log.

```mermaid
flowchart TD
    A["Server action or job"] --> B["withAuditedMutation(actor, actionType)"]
    B --> C["BEGIN transaction"]
    C --> D["set_config('app.current_*') session GUCs"]
    D --> E["Business mutation on an audited table"]
    E --> F["AFTER-row trigger: audit_trigger_function()"]
    F --> G["INSERT into AuditLog"]
    G --> H["COMMIT"]
```

The trigger reads the tenant, user, action and justification from PostgreSQL session settings that `withAuditedMutation` sets inside the same transaction. A mutation made outside that wrapper writes an audit row with no attribution — which is why the discipline test in `src/data-access/__tests__/` fails the build when a new unaudited write appears.
