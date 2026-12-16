# API Reference

> **Generated file — do not edit by hand.**
> Produced by `scripts/generate-reference-docs.mjs` from `prisma/schema.prisma`
> and the `src/` tree. Regenerate with `pnpm docs:reference`.
>
> Source commit: `f53f998` (sapiex/confident-cerf-nx5da4)

AEGIS has two callable surfaces.

**HTTP endpoints** (17) are conventional routes under `/api`, used
for file downloads, streamed exports and health checks.

**Server actions** (246 exported
functions across 131 modules) are the primary surface. They are
invoked directly from React components rather than over HTTP, so they have no
URL — the function signature is the contract. Every one runs on the server and
derives the caller's tenant from the session.

The *Audited* column marks modules routing writes through
`withAuditedMutation`, which opens the transaction and sets the session context
the database audit trigger reads.

## HTTP endpoints

### `— /api/auth/[...all]`

Better Auth API route handler

- Source: `src/app/api/auth/[...all]/route.ts`
- Rendering: `default`

### `GET /api/dashboard`

- Source: `src/app/api/dashboard/route.ts`
- Rendering: `force-dynamic`

### `GET /api/download`

Generate a presigned S3 download URL and redirect to it.

- Source: `src/app/api/download/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/annual-plan`

"Export for Board": one version's engagement schedule as XLSX — the frozen

- Source: `src/app/api/exports/annual-plan/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/audit-plans`

- Source: `src/app/api/exports/audit-plans/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/compliance`

- Source: `src/app/api/exports/compliance/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/findings`

- Source: `src/app/api/exports/findings/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/irac`

of exceptions, one branch-wise summary, one run log (hashes and parameter

- Source: `src/app/api/exports/irac/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/quality/[cycleId]`

QA pack for a cycle (SDD M13 "External QA support"): conformance by

- Source: `src/app/api/exports/quality/[cycleId]/route.ts`
- Rendering: `force-dynamic`

### `GET /api/exports/regulatory-atr`

Action Taken Report export for the Regulatory Hub (SDD M19). Tenant from

- Source: `src/app/api/exports/regulatory-atr/route.ts`
- Rendering: `force-dynamic`

### `GET /api/governance/agenda-pack`

Downloads the ACB agenda pack. With a meetingId whose meeting has a pack

- Source: `src/app/api/governance/agenda-pack/route.ts`
- Rendering: `force-dynamic`

### `GET /api/health`

- Source: `src/app/api/health/route.ts`
- Rendering: `force-dynamic`

### `GET /api/loan-portfolio/template`

Returns a downloadable Excel template for the specified loan module.

- Source: `src/app/api/loan-portfolio/template/route.ts`
- Rendering: `force-dynamic`

### `GET /api/notifications`

The session user's bell: unread count and the newest 20 notifications, or

- Source: `src/app/api/notifications/route.ts`
- Rendering: `force-dynamic`

### `POST / GET /api/reports/board-report`

Generate a PDF board report, store in S3, create audit trail record.

- Source: `src/app/api/reports/board-report/route.ts`
- Rendering: `force-dynamic`

### `GET /api/reports/gap-analysis`

Generate XLSX gap analysis report from IS audit checklists (R104).

- Source: `src/app/api/reports/gap-analysis/route.ts`
- Rendering: `force-dynamic`

### `GET /api/risk-mis/inspection-pack`

One-click RBI Inspection Support Pack (SDD p69). "zip" (default) bundles

- Source: `src/app/api/risk-mis/inspection-pack/route.ts`
- Rendering: `force-dynamic`

## Server actions

### (root)

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `auditee.ts` | — | `submitAuditeeResponse`, `requestEvidenceUpload`, `confirmEvidenceUpload`, `getEvidenceDownloadUrl` | AuditeeResponse, Evidence, Observation, ObservationTimeline |
| `compliance-management.ts` | — | `addCustomRequirement`, `markAsNotApplicable`, `revertNotApplicable`, `fetchMasterDirections`, `fetchMasterDirectionItems`, `searchCirculars`, `fetchCustomRequirements` | — |
| `notification-preferences.ts` | — | `updatePreferences` | — |
| `onboarding-excel-upload.ts` | — | `downloadOrgStructureTemplate`, `uploadOrgStructureExcel` | — |
| `onboarding.ts` | — | `saveWizardStep`, `getWizardProgress`, `completeOnboarding` | — |
| `settings.ts` | — | `updateTenantSettings` | Tenant |
| `user-invitations.ts` | yes | `sendUserInvitations`, `acceptInvitation`, `resendInvitation`, `revokeInvitation` | Account, User |
| `users.ts` | — | `updateUserRoles` | — |

### account-examination

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `account-examination/save-response.ts` | yes | `saveAccountExamResponse` | AccountExamResponse, AuditEngagement, ExaminationQuestion, PopulationRecord |

### admin

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `admin/audit-chain.ts` | — | `runAuditChainVerification`, `exportChainAttestation` | — |
| `admin/manage-branch.ts` | yes | `updateBranchProfile` | Branch |
| `admin/manage-calendar.ts` | — | `createCalendarEvent`, `updateCalendarEvent`, `deleteCalendarEvent` | AuditCalendar |
| `admin/manage-templates.ts` | — | `createReportTemplate`, `deactivateTemplate` | ReportTemplate |
| `admin/manage-zone.ts` | yes | `manageZone`, `deleteZone` | Zone |

### ai-insights

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `ai-insights/suggestions.ts` | — | `getSmartSuggestions` | — |

### audit-execution

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `audit-execution/assign-team.ts` | — | `assignTeamMember`, `removeTeamMember` | AuditTeamMember |
| `audit-execution/bh-certificate.ts` | — | `signBhCertificate`, `countersignBhCertificate`, `getBhCertificateStatus` | AuditEngagement |
| `audit-execution/cash-verification.ts` | — | `saveCashVerification`, `getCashVerificationAction` | AuditEngagement, CashCheck |
| `audit-execution/create-engagement.ts` | — | `createEngagement` | AuditEngagement, AuditModule, Branch, EngagementModule |
| `audit-execution/import-loan-csv.ts` | — | `importLoanReviewCsv` | AuditEngagement |
| `audit-execution/transition-engagement-status.ts` | — | `transitionEngagementStatus` | AuditEngagement |

### audit-plans

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `audit-plans/approve-annual-plan.ts` | yes | `approveAnnualPlan` | — |
| `audit-plans/generate-annual-plan.ts` | yes | `generateAnnualPlan` | AnnualAuditPlan, AuditEngagement, AuditPlan |
| `audit-plans/record-board-approval.ts` | yes | `recordBoardApproval` | — |
| `audit-plans/return-annual-plan.ts` | yes | `returnAnnualPlan` | — |
| `audit-plans/revise-annual-plan.ts` | yes | `reviseAnnualPlan` | AnnualAuditPlan, AuditPlan |
| `audit-plans/schedule-surprise-audit.ts` | — | `scheduleSurpriseAudit` | AuditEngagement, AuditPlan, Branch |
| `audit-plans/simulate-plan.ts` | — | `simulatePlan` | Branch |
| `audit-plans/submit-annual-plan.ts` | yes | `submitAnnualPlan` | AuditEngagement, User |

### audit-universe

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `audit-universe/coverage.ts` | yes | `saveCoverage`, `removeCoverage` | AuditUniverseCoverage, AuditUniverseEntity |
| `audit-universe/entities.ts` | yes | `createUniverseEntity`, `updateUniverseEntity`, `syncBranchesToUniverse` | AuditUniverseEntity, Branch |

### compliance

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `compliance/acb-reporting.ts` | — | `generateAcbReport` | BoardReport, ComplianceItem |
| `compliance/ace-processing.ts` | — | `processAceQuarterly`, `reviewAceItem` | ComplianceItem |
| `compliance/run-escalation-job.ts` | yes | `runEscalationJob`, `runEscalationJobInternal` | ComplianceItem, NotificationQueue, User |
| `compliance/submit-branch-response.ts` | — | `submitBranchResponse` | ComplianceItem |
| `compliance/zac-review.ts` | — | `zacReviewCompliance` | ComplianceItem |

### concurrent-audit

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `concurrent-audit/assignments.ts` | yes | `saveConcurrentAssignment`, `setConcurrentAssignmentActive` | Branch, ConcurrentAuditAssignment, ConcurrentAuditTemplate, User |
| `concurrent-audit/templates.ts` | yes | `saveConcurrentTemplate`, `loadStandardConcurrentTemplates` | ConcurrentAuditTemplate |
| `concurrent-audit/workbench.ts` | yes | `saveConcurrentEntry`, `markRemainingSatisfactory`, `submitConcurrentPeriod`, `linkConcurrentEntry` | ConcurrentAuditAssignment, ConcurrentAuditEntry, ConcurrentAuditEscalation, ConcurrentAuditPeriod, ConcurrentAuditTemplate, Observation, User |

### continuous-auditing

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `continuous-auditing/escalate.ts` | yes | `escalateExceptions` | AuditEngagement, AuditModule, DataException, Observation, ObservationTimeline |
| `continuous-auditing/guard.ts` | — | `continuousAuditingEnabled` | — |
| `continuous-auditing/rules.ts` | yes | `installCaRulePack`, `saveCaRule`, `toggleCaRule` | CaRule |
| `continuous-auditing/run-rules.ts` | — | `runCaRulesNow` | — |
| `continuous-auditing/triage.ts` | yes | `changeExceptionStatus`, `assignExceptions`, `addExceptionNote` | DataException, User |
| `continuous-auditing/upload-data.ts` | — | `uploadCaData` | — |

### control-library

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `control-library/controls.ts` | yes | `saveControl`, `setControlActive` | AuditArea, ControlLibrary, RiskRegister |
| `control-library/procedures.ts` | yes | `saveTestProcedure`, `removeTestProcedure` | ControlLibrary, TestProcedure, WorkProgramItem |
| `control-library/work-program.ts` | yes | `generateWorkProgram`, `updateWorkProgramItem`, `removeWorkProgramItem`, `raiseObservationFromWorkProgramItem` | AuditEngagement, AuditModule, AuditTeamMember, ControlLibrary, Observation, ObservationTimeline, WorkProgramItem |

### examination-questions

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `examination-questions/manage-questions.ts` | — | `addQuestion`, `updateQuestion`, `deactivateQuestion`, `reactivateQuestion` | ExaminationQuestion |

### governance

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `governance/calendar.ts` | yes | `seedDefaultReviewItems`, `saveReviewItem`, `recordReviewCompletion` | BoardReviewCompletion, BoardReviewItem, Committee, CommitteeMeeting |
| `governance/committees.ts` | yes | `saveCommittee`, `saveCommitteeMember`, `removeCommitteeMember` | Committee, CommitteeMember, User |
| `governance/guard.ts` | — | `moduleOff` | — |
| `governance/meetings.ts` | yes | `scheduleMeeting`, `recordMinutes`, `uploadMeetingMinutes`, `addDecision`, `addActionItem`, `updateActionItem`, `attachAgendaPack` | Committee, CommitteeActionItem, CommitteeDecision, CommitteeMeeting, User |
| `governance/policies.ts` | yes | `createPolicy`, `updatePolicy`, `uploadPolicyVersion`, `recordPolicyReview` | PolicyDocument, PolicyVersion, User |

### irac

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `irac/import-loans.ts` | yes | `importIracLoans` | IracImport, IracLoanRecord |
| `irac/publish-parameters.ts` | yes | `publishIracParameters` | Tenant |
| `irac/run-irac.ts` | yes | `runIrac` | IracException, IracPosition, IracRun |

### is-audit

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `is-audit/applications.ts` | yes | `saveApplication`, `setApplicationActive` | ApplicationInventory |
| `is-audit/checklists.ts` | yes | `startChecklist`, `saveChecklistResponse`, `completeChecklist`, `raiseObservationFromItem` | ApplicationInventory, AuditEngagement, AuditModule, IsAuditChecklist, Observation, ObservationTimeline |
| `is-audit/dr-drills.ts` | yes | `planDrDrill`, `recordDrDrillResult`, `cancelDrDrill` | ApplicationInventory, IsDrDrill |
| `is-audit/guard.ts` | — | `guardIsAudit` | — |
| `is-audit/vendors.ts` | yes | `saveVendorAssessment` | ApplicationInventory, VendorRiskAssessment |

### issues

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `issues/action-plans.ts` | yes | `createActionPlan`, `assignActionPlanOwner`, `reviseActionPlanDueDate`, `cancelActionPlan`, `completeActionPlan`, `addMilestone`, `setMilestoneStatus` | ActionPlan, ActionPlanMilestone, Issue, User |
| `issues/issues.ts` | yes | `createIssue`, `promoteObservationToIssue`, `assignIssueOwner`, `requestIssueClosure`, `approveIssueClosure`, `rejectIssueClosure`, `acceptIssueRisk` | Issue, Observation, User |
| `issues/progress.ts` | — | `issuesSession`, `syncIssueProgress` | ActionPlan, Issue |

### loan-portfolio

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `loan-portfolio/get-portfolio-summary.ts` | — | `getPortfolioSummary` | — |
| `loan-portfolio/import-loan-portfolio.ts` | yes | `importLoanPortfolio` | AuditEngagement, AuditModule, PopulationRecord |
| `loan-portfolio/parse-excel-file.ts` | — | `parseExcelFile` | — |

### module-admin

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `module-admin/add-bank-statement.ts` | yes | `addBankStatement` | AuditModule, ExaminationNode |
| `module-admin/edit-statement.ts` | yes | `editStatement` | ExaminationNode |
| `module-admin/install-pack.ts` | — | `installPackAction` | — |
| `module-admin/reorder-statement.ts` | yes | `reorderStatement` | ExaminationNode |
| `module-admin/save-module-weights.ts` | yes | `saveModuleWeights` | AuditModule |
| `module-admin/toggle-module.ts` | yes | `toggleModule` | AuditModule |
| `module-admin/uninstall-pack.ts` | yes | `uninstallPackAction` | — |
| `module-admin/upload-pack.ts` | — | `uploadPackAction` | — |

### notifications

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `notifications/mark-read.ts` | — | `markNotificationRead`, `markAllNotificationsRead` | — |

### observations

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `observations/create.ts` | — | `createObservation` | Observation, ObservationTimeline |
| `observations/resolve-fieldwork.ts` | — | `resolveFieldwork` | Observation, ObservationTimeline |
| `observations/transition.ts` | — | `transitionObservation` | ComplianceItem, Observation, ObservationTimeline |

### quality

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `quality/complete-cycle.ts` | yes | `completeQaCycle` | QaAssessmentCycle |
| `quality/create-action.ts` | yes | `createQaImprovementAction` | QaImprovementAction, User |
| `quality/create-cycle.ts` | yes | `createQaCycle` | QaAssessmentCycle, QaSelfAssessment |
| `quality/rate-criterion.ts` | yes | `rateQaCriterion` | QaAssessmentCycle, QaSelfAssessment |
| `quality/update-action-status.ts` | yes | `updateQaActionStatus` | QaImprovementAction |

### ram

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `ram/approve-assessment.ts` | yes | `approveRamAssessment` | Branch, RamAssessment |
| `ram/compute-assessment.ts` | yes | `computeRamAssessment` | RamAssessment, RamParameterConfig |
| `ram/create-assessment.ts` | yes | `createRamAssessment` | Branch, RamAssessment |
| `ram/save-scores.ts` | yes | `saveRamScores` | RamAssessment, RamAssessmentScore |

### rbia

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `rbia/bm-evidence.ts` | — | `requestBmEvidenceUpload`, `confirmBmEvidenceUpload` | ActionPoint, Evidence |
| `rbia/examination.ts` | yes | `saveExaminationResponse`, `autoSelectModulesAction`, `addModuleSelectionAction`, `removeModuleSelectionAction` | ActionPoint, AuditEngagement, AuditModule, EngagementModule, ExaminationNode, ExaminationResponse |
| `rbia/findings.ts` | yes | `createActionPoint`, `updateActionPoint`, `deleteActionPoint`, `promoteToObservation`, `submitBmResponse` | ActionPoint, AuditEngagement, BmResponseBatch, Observation |
| `rbia/freeze.ts` | yes | `freezeRbiaScore` | ActionPoint, AuditEngagement, AuditModule, BmResponseBatch, BranchRbiaScore, EngagementModule, EngagementStatement, ExaminationNode, ExaminationResponse |
| `rbia/meetings.ts` | — | `recordMeeting`, `signOffMeeting` | AuditEngagement, EngagementMeeting |
| `rbia/revise-score.ts` | yes | `reviseScore` | ExaminationResponse |
| `rbia/score-statement.ts` | yes | `scoreStatement` | AuditEngagement, ExaminationResponse |
| `rbia/section-not-applicable.ts` | yes | `setSectionNotApplicable` | AuditEngagement, EngagementSectionNa, ExaminationNode, ExaminationResponse |

### regulatory

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `regulatory/atr.ts` | yes | `transitionAtr` | RegulatoryAtrEvent, RegulatoryObservation |
| `regulatory/escalation.ts` | — | `runRegulatoryEscalation` | — |
| `regulatory/observations.ts` | yes | `createRegulatoryObservation`, `bulkCreateRegulatoryParas`, `updateRegulatoryParaDetails`, `saveAtrDraft` | RegulatoryObservation |
| `regulatory/para-actions.ts` | yes | `addParaAction`, `updateParaActionStatus` | Branch, ComplianceItem, Observation, RegulatoryObservation, RegulatoryParaAction, User |
| `regulatory/shared.ts` | — | `regulatoryModuleGate`, `activeUserIdsWithRoles` | User |

### repeat-findings

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `repeat-findings/confirm.ts` | yes | `confirmRepeatFinding`, `dismissRepeatFinding` | Observation, ObservationTimeline |
| `repeat-findings/detect.ts` | — | `detectRepeatFindings` | — |

### reports

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `reports/generate-pdf.ts` | yes | `generatePdfReport` | BoardReport, ReportTemplate |
| `reports/generate-xlsx.ts` | yes | `generateXlsxReport` | BoardReport, ReportTemplate |
| `reports/transition-report.ts` | — | `transitionReportStatus` | AuditEngagement |

### requisitions

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `requisitions/close.ts` | yes | `closeRequisition` | DataRequisition |
| `requisitions/create-from-template.ts` | yes | `createRequisitionFromTemplate` | AuditEngagement, DataRequisition, DataRequisitionItem |
| `requisitions/evidence.ts` | yes | `requestRequisitionEvidenceUpload`, `confirmRequisitionEvidenceUpload`, `getRequisitionEvidenceDownloadUrl` | DataRequisitionItem, Evidence |
| `requisitions/respond-item.ts` | yes | `respondToRequisitionItem` | DataRequisitionItem |
| `requisitions/review-item.ts` | yes | `reviewRequisitionItem` | DataRequisitionItem |
| `requisitions/send.ts` | yes | `sendRequisition` | DataRequisition, DataRequisitionItem |
| `requisitions/shared.ts` | — | `loadItemContext`, `loadRequisitionContext`, `branchHeadIds`, `requireEngagementScope` | DataRequisition, DataRequisitionItem, User |
| `requisitions/template.ts` | — | `saveRequisitionTemplate` | — |
| `requisitions/update-items.ts` | yes | `updateRequisitionDraft`, `addRequisitionItem` | DataRequisition, DataRequisitionItem |

### risk-mis

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `risk-mis/housekeeping.ts` | yes | `saveHousekeepingReadings`, `importHousekeepingCsv`, `saveHousekeepingThreshold`, `resetHousekeepingThreshold` | HousekeepingMetric, User |
| `risk-mis/regulatory-metrics.ts` | yes | `saveRegulatoryMetrics` | — |

### risk-register

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `risk-register/authorize.ts` | — | `moduleDisabledError` | — |
| `risk-register/kris.ts` | yes | `createKri`, `recordKriValue`, `updateKriThresholds` | KeyRiskIndicator, RiskRegister |
| `risk-register/linkages.ts` | yes | `linkRiskToEngagement`, `unlinkRiskFromEngagement` | AuditEngagement, RiskAuditLinkage, RiskRegister |
| `risk-register/risks.ts` | yes | `createRisk`, `updateRisk` | AuditUniverseEntity, RiskRegister, User |

### sampling

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `sampling/generate-sample.ts` | yes | `generateSampleAction` | PopulationRecord, SamplingConfig |
| `sampling/save-criteria.ts` | — | `saveSamplingCriteria` | SamplingConfig |

### treasury

| Module | Audited | Exported functions | Tables touched |
|---|---|---|---|
| `treasury/brokers.ts` | yes | `saveApprovedBroker`, `importDeals`, `recordBreachReason` | ApprovedBroker, TreasuryBreachNote, TreasuryDeal |
| `treasury/certification.ts` | yes | `createCertification`, `saveCertificationChecklist`, `transitionCertification` | TreasuryCertification, User |
| `treasury/interbank.ts` | yes | `saveCounterparty`, `recordExposure`, `deleteExposure` | InterbankCounterparty, InterbankExposure |
| `treasury/limits.ts` | yes | `saveTreasuryLimits`, `addBalanceFigure` | TreasuryBalanceFigure, TreasuryLimitConfig |
| `treasury/reconciliation.ts` | yes | `runReconciliation` | InvestmentRecord, TreasuryReconciliation, TreasuryReconciliationLine |
| `treasury/register.ts` | yes | `importInvestmentRegister`, `deleteInvestmentRecord` | InvestmentRecord |
| `treasury/shared.ts` | — | `readCsvUpload` | — |

