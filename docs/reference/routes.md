# Route List

> **Generated file — do not edit by hand.**
> Produced by `scripts/generate-reference-docs.mjs` from `prisma/schema.prisma`
> and the `src/` tree. Regenerate with `pnpm docs:reference`.
>
> Source commit: `f53f998` (sapiex/confident-cerf-nx5da4)

Every addressable path in the application: **113 pages** and
**17 HTTP endpoints**.

Pages are React Server Components under the Next.js App Router. Route groups in
parentheses — `(dashboard)`, `(auth)` — organise files without appearing in
the URL, so they are stripped here.

## Pages

| Route | Source |
|---|---|
| `/` | `src/app/page.tsx` |
| `/accept-invite` | `src/app/accept-invite/page.tsx` |
| `/admin` | `src/app/(dashboard)/admin/page.tsx` |
| `/admin/audit-chain` | `src/app/(dashboard)/admin/audit-chain/page.tsx` |
| `/admin/branches` | `src/app/(dashboard)/admin/branches/page.tsx` |
| `/admin/ram-config` | `src/app/(dashboard)/admin/ram-config/page.tsx` |
| `/admin/templates` | `src/app/(dashboard)/admin/templates/page.tsx` |
| `/admin/users` | `src/app/(dashboard)/admin/users/page.tsx` |
| `/admin/zones` | `src/app/(dashboard)/admin/zones/page.tsx` |
| `/analytics` | `src/app/(dashboard)/analytics/page.tsx` |
| `/audit-execution` | `src/app/(dashboard)/audit-execution/page.tsx` |
| `/audit-execution/[engagementId]` | `src/app/(dashboard)/audit-execution/[engagementId]/page.tsx` |
| `/audit-execution/[engagementId]/bh-certificate` | `src/app/(dashboard)/audit-execution/[engagementId]/bh-certificate/page.tsx` |
| `/audit-execution/[engagementId]/cash-verification` | `src/app/(dashboard)/audit-execution/[engagementId]/cash-verification/page.tsx` |
| `/audit-execution/[engagementId]/rbia` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/page.tsx` |
| `/audit-execution/[engagementId]/rbia/examination/[moduleCode]` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/examination/[moduleCode]/page.tsx` |
| `/audit-execution/[engagementId]/rbia/findings` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/findings/page.tsx` |
| `/audit-execution/[engagementId]/rbia/loan-portfolio` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/loan-portfolio/page.tsx` |
| `/audit-execution/[engagementId]/rbia/meetings` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/meetings/page.tsx` |
| `/audit-execution/[engagementId]/rbia/module/[moduleCode]` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/module/[moduleCode]/page.tsx` |
| `/audit-execution/[engagementId]/rbia/questions` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/questions/page.tsx` |
| `/audit-execution/[engagementId]/rbia/requisition` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/requisition/page.tsx` |
| `/audit-execution/[engagementId]/rbia/sampling` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/sampling/page.tsx` |
| `/audit-execution/[engagementId]/rbia/score` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/score/page.tsx` |
| `/audit-execution/[engagementId]/rbia/work-program` | `src/app/(dashboard)/audit-execution/[engagementId]/rbia/work-program/page.tsx` |
| `/audit-execution/[engagementId]/report` | `src/app/(dashboard)/audit-execution/[engagementId]/report/page.tsx` |
| `/audit-execution/create` | `src/app/(dashboard)/audit-execution/create/page.tsx` |
| `/audit-plans` | `src/app/(dashboard)/audit-plans/page.tsx` |
| `/audit-trail` | `src/app/(dashboard)/audit-trail/page.tsx` |
| `/audit-universe` | `src/app/(dashboard)/audit-universe/page.tsx` |
| `/audit-universe/[entityId]` | `src/app/(dashboard)/audit-universe/[entityId]/page.tsx` |
| `/auditee` | `src/app/(dashboard)/auditee/page.tsx` |
| `/auditee/[id]` | `src/app/(dashboard)/auditee/[id]/page.tsx` |
| `/auditee/[id]/action-points` | `src/app/(dashboard)/auditee/[id]/action-points/page.tsx` |
| `/auditee/requisitions` | `src/app/(dashboard)/auditee/requisitions/page.tsx` |
| `/auditee/requisitions/[requisitionId]` | `src/app/(dashboard)/auditee/requisitions/[requisitionId]/page.tsx` |
| `/calendar` | `src/app/(dashboard)/calendar/page.tsx` |
| `/compliance` | `src/app/(dashboard)/compliance/page.tsx` |
| `/compliance/acb` | `src/app/(dashboard)/compliance/acb/page.tsx` |
| `/compliance/ace` | `src/app/(dashboard)/compliance/ace/page.tsx` |
| `/concurrent-audit` | `src/app/(dashboard)/concurrent-audit/page.tsx` |
| `/concurrent-audit/assignments` | `src/app/(dashboard)/concurrent-audit/assignments/page.tsx` |
| `/concurrent-audit/reports` | `src/app/(dashboard)/concurrent-audit/reports/page.tsx` |
| `/concurrent-audit/templates` | `src/app/(dashboard)/concurrent-audit/templates/page.tsx` |
| `/concurrent-audit/workbench/[assignmentId]` | `src/app/(dashboard)/concurrent-audit/workbench/[assignmentId]/page.tsx` |
| `/continuous-auditing` | `src/app/(dashboard)/continuous-auditing/page.tsx` |
| `/continuous-auditing/data` | `src/app/(dashboard)/continuous-auditing/data/page.tsx` |
| `/continuous-auditing/data/[uploadId]` | `src/app/(dashboard)/continuous-auditing/data/[uploadId]/page.tsx` |
| `/continuous-auditing/exceptions` | `src/app/(dashboard)/continuous-auditing/exceptions/page.tsx` |
| `/continuous-auditing/rules` | `src/app/(dashboard)/continuous-auditing/rules/page.tsx` |
| `/controls` | `src/app/(dashboard)/controls/page.tsx` |
| `/controls/[controlId]` | `src/app/(dashboard)/controls/[controlId]/page.tsx` |
| `/controls/effectiveness` | `src/app/(dashboard)/controls/effectiveness/page.tsx` |
| `/dashboard` | `src/app/(dashboard)/dashboard/page.tsx` |
| `/findings` | `src/app/(dashboard)/findings/page.tsx` |
| `/findings/[id]` | `src/app/(dashboard)/findings/[id]/page.tsx` |
| `/findings/new` | `src/app/(dashboard)/findings/new/page.tsx` |
| `/forgot-password` | `src/app/(auth)/forgot-password/page.tsx` |
| `/governance` | `src/app/(dashboard)/governance/page.tsx` |
| `/governance/agenda` | `src/app/(dashboard)/governance/agenda/page.tsx` |
| `/governance/calendar` | `src/app/(dashboard)/governance/calendar/page.tsx` |
| `/governance/committees` | `src/app/(dashboard)/governance/committees/page.tsx` |
| `/governance/committees/[committeeId]` | `src/app/(dashboard)/governance/committees/[committeeId]/page.tsx` |
| `/governance/meetings/[meetingId]` | `src/app/(dashboard)/governance/meetings/[meetingId]/page.tsx` |
| `/governance/policies` | `src/app/(dashboard)/governance/policies/page.tsx` |
| `/governance/policies/[policyId]` | `src/app/(dashboard)/governance/policies/[policyId]/page.tsx` |
| `/insights` | `src/app/(dashboard)/insights/page.tsx` |
| `/irac` | `src/app/(dashboard)/irac/page.tsx` |
| `/irac/parameters` | `src/app/(dashboard)/irac/parameters/page.tsx` |
| `/irac/runs/[runId]` | `src/app/(dashboard)/irac/runs/[runId]/page.tsx` |
| `/is-audit` | `src/app/(dashboard)/is-audit/page.tsx` |
| `/is-audit/checklists` | `src/app/(dashboard)/is-audit/checklists/page.tsx` |
| `/is-audit/checklists/[checklistId]` | `src/app/(dashboard)/is-audit/checklists/[checklistId]/page.tsx` |
| `/is-audit/dr-drills` | `src/app/(dashboard)/is-audit/dr-drills/page.tsx` |
| `/is-audit/gap-analysis` | `src/app/(dashboard)/is-audit/gap-analysis/page.tsx` |
| `/is-audit/vendors` | `src/app/(dashboard)/is-audit/vendors/page.tsx` |
| `/issues` | `src/app/(dashboard)/issues/page.tsx` |
| `/issues/[id]` | `src/app/(dashboard)/issues/[id]/page.tsx` |
| `/issues/new` | `src/app/(dashboard)/issues/new/page.tsx` |
| `/login` | `src/app/(auth)/login/page.tsx` |
| `/onboarding` | `src/app/(onboarding)/onboarding/page.tsx` |
| `/pre-audit-profiling/[branchId]` | `src/app/(dashboard)/pre-audit-profiling/[branchId]/page.tsx` |
| `/quality` | `src/app/(dashboard)/quality/page.tsx` |
| `/quality/cycles/[cycleId]` | `src/app/(dashboard)/quality/cycles/[cycleId]/page.tsx` |
| `/ram` | `src/app/(dashboard)/ram/page.tsx` |
| `/ram/[assessmentId]` | `src/app/(dashboard)/ram/[assessmentId]/page.tsx` |
| `/regulatory` | `src/app/(dashboard)/regulatory/page.tsx` |
| `/regulatory/[id]` | `src/app/(dashboard)/regulatory/[id]/page.tsx` |
| `/regulatory/new` | `src/app/(dashboard)/regulatory/new/page.tsx` |
| `/reports` | `src/app/(dashboard)/reports/page.tsx` |
| `/reset-password` | `src/app/(auth)/reset-password/page.tsx` |
| `/risk-mis` | `src/app/(dashboard)/risk-mis/page.tsx` |
| `/risk-mis/dashboards` | `src/app/(dashboard)/risk-mis/dashboards/page.tsx` |
| `/risk-mis/dashboards/inputs` | `src/app/(dashboard)/risk-mis/dashboards/inputs/page.tsx` |
| `/risk-mis/housekeeping` | `src/app/(dashboard)/risk-mis/housekeeping/page.tsx` |
| `/risk-mis/inspection-pack` | `src/app/(dashboard)/risk-mis/inspection-pack/page.tsx` |
| `/risk-register` | `src/app/(dashboard)/risk-register/page.tsx` |
| `/risk-register/[riskId]` | `src/app/(dashboard)/risk-register/[riskId]/page.tsx` |
| `/risk-register/simulate` | `src/app/(dashboard)/risk-register/simulate/page.tsx` |
| `/settings` | `src/app/(dashboard)/settings/page.tsx` |
| `/settings/compliance` | `src/app/(dashboard)/settings/compliance/page.tsx` |
| `/settings/modules` | `src/app/(dashboard)/settings/modules/page.tsx` |
| `/settings/modules/[moduleCode]/statements` | `src/app/(dashboard)/settings/modules/[moduleCode]/statements/page.tsx` |
| `/settings/notifications` | `src/app/(dashboard)/settings/notifications/page.tsx` |
| `/treasury` | `src/app/(dashboard)/treasury/page.tsx` |
| `/treasury/brokers` | `src/app/(dashboard)/treasury/brokers/page.tsx` |
| `/treasury/certifications` | `src/app/(dashboard)/treasury/certifications/page.tsx` |
| `/treasury/certifications/[id]` | `src/app/(dashboard)/treasury/certifications/[id]/page.tsx` |
| `/treasury/interbank` | `src/app/(dashboard)/treasury/interbank/page.tsx` |
| `/treasury/limits` | `src/app/(dashboard)/treasury/limits/page.tsx` |
| `/treasury/reconciliation` | `src/app/(dashboard)/treasury/reconciliation/page.tsx` |
| `/treasury/reconciliation/[id]` | `src/app/(dashboard)/treasury/reconciliation/[id]/page.tsx` |
| `/treasury/register` | `src/app/(dashboard)/treasury/register/page.tsx` |

## HTTP endpoints

| Endpoint | Methods | Rendering | Purpose |
|---|---|---|---|
| `/api/auth/[...all]` | — | default | Better Auth API route handler |
| `/api/dashboard` | GET | force-dynamic |  |
| `/api/download` | GET | force-dynamic | Generate a presigned S3 download URL and redirect to it. |
| `/api/exports/annual-plan` | GET | force-dynamic | "Export for Board": one version's engagement schedule as XLSX — the frozen |
| `/api/exports/audit-plans` | GET | force-dynamic |  |
| `/api/exports/compliance` | GET | force-dynamic |  |
| `/api/exports/findings` | GET | force-dynamic |  |
| `/api/exports/irac` | GET | force-dynamic | of exceptions, one branch-wise summary, one run log (hashes and parameter |
| `/api/exports/quality/[cycleId]` | GET | force-dynamic | QA pack for a cycle (SDD M13 "External QA support"): conformance by |
| `/api/exports/regulatory-atr` | GET | force-dynamic | Action Taken Report export for the Regulatory Hub (SDD M19). Tenant from |
| `/api/governance/agenda-pack` | GET | force-dynamic | Downloads the ACB agenda pack. With a meetingId whose meeting has a pack |
| `/api/health` | GET | force-dynamic |  |
| `/api/loan-portfolio/template` | GET | force-dynamic | Returns a downloadable Excel template for the specified loan module. |
| `/api/notifications` | GET | force-dynamic | The session user's bell: unread count and the newest 20 notifications, or |
| `/api/reports/board-report` | POST, GET | force-dynamic | Generate a PDF board report, store in S3, create audit trail record. |
| `/api/reports/gap-analysis` | GET | force-dynamic | Generate XLSX gap analysis report from IS audit checklists (R104). |
| `/api/risk-mis/inspection-pack` | GET | force-dynamic | One-click RBI Inspection Support Pack (SDD p69). "zip" (default) bundles |
