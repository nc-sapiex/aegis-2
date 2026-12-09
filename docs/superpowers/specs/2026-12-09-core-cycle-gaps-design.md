# Core-cycle gaps: plan approval, data requisition, notification bell

Date: 2026-12-09. Branch: `feat/core-cycle-gaps` (from `origin/main` 9e637c5).
Source: RBIAS SDD v3.0 §M1 (Annual Audit Plan Generator), §M2 (Pre-Audit),
§M7 / Tech stack ("Nodemailer + in-app notification system").

## Intent

aegis-2 implements the SDD's core cycle except three pieces a first customer
touches every week. This increment closes them before any non-core module
(M8–M20) is ported. Later increments port the non-core modules from AEGIS 1.x
behind feature flags ("port and harden", decided 2026-12-09).

## Goals

1. **Annual plan approval (M1).** A fiscal-year plan has a lifecycle and a
   version; fieldwork on planned engagements waits for approval.
2. **Pre-audit data requisition (M2).** The lead auditor asks the branch for
   documents and data before fieldwork; the Branch Head answers in AEGIS.
3. **In-app notifications.** The top-bar bell (a placeholder today,
   `src/components/layout/top-bar.tsx:135`) shows real notifications.

## Non-goals

- Drag-and-drop rescheduling, workload balancing (SDD M1 extras): later.
- Requisition reminders/escalation jobs: the bell + one email on send is enough now.
- Websockets / push / PWA notifications.
- Admin-editable email templates.
- Any M8–M20 module.

## Anti-goals (a failure even if it works)

- A planned engagement reaching Team Assigned under an unapproved plan.
- One person both submitting and approving the same plan version.
- A notification visible to another tenant, or a bell that hides rows because
  the user turned email off.
- A schema change that skips RLS, the audit trigger, or `db:verify`.

## Constraints

- Every new tenant table: `tenantId`, listed in `prisma/sql/rls-tables.ts`,
  covered by `070_rls_policies.sql`, audit trigger attached where the table
  holds business decisions (`AnnualAuditPlan`, `DataRequisition`,
  `DataRequisitionItem`; not `InAppNotification`). Keep the three audit-trigger
  lists in step (`manifest.ts`, `src/lib/audit-triggers.ts`, `020_…sql`).
- Writes go through the DAL 5-step pattern and `withAuditedMutation`.
- Permissions live in `src/lib/permissions.ts`; the static authorization test
  must pass.
- DESIGN.md look (register vocabulary, state words), English only (D7).
- Single Docker image; no new infrastructure.
- Integration/E2E are verified in CI; nothing here touches the dev DB.

## Approaches considered

| Approach                                               | Trade-off                                                           | Decision               |
| ------------------------------------------------------ | ------------------------------------------------------------------- | ---------------------- |
| Port from AEGIS 1.x                                    | 1.x has neither plan approval nor requisition                       | n/a for this increment |
| Build fresh from SDD on aegis-2's kernel               | Matches SDD and current conventions                                 | **Chosen**             |
| Approval as a status on each quarterly `AuditPlan` row | No home for version, board ref, or one approval per year            | Rejected               |
| In-app notifications by reading `NotificationQueue`    | Queue rows are email jobs; skipped when email is off; no read state | Rejected: new table    |

## Decisions (user, 2026-12-09; the builder-check answers above and below are Claude's calls under the user's /goal delegation)

- Approver chain: Audit Manager drafts and submits; **CAE approves** (must not
  be the submitter); CAE then **records the ACB/Board resolution number and
  date**, which locks the version.
- Gate: planned engagements are **blocked** at `PLANNED → TEAM_ASSIGNED` until
  their annual plan is approved. Surprise (`auditType = "SURPRISE"`) audits are
  not gated.

## Design

### 1. Annual plan approval

New model `AnnualAuditPlan`:
`id, tenantId, fiscalYear (Int, e.g. 2025 for FY 2025-26), version (Int),
status AnnualPlanStatus, submittedById?, submittedAt?, approvedById?,
approvedAt?, boardResolutionRef?, boardApprovedAt? (Date), returnReason?,
supersedesId? (self FK), createdById, createdAt, updatedAt`.
Unique `(tenantId, fiscalYear, version)`.

`enum AnnualPlanStatus { DRAFT SUBMITTED APPROVED BOARD_APPROVED SUPERSEDED }`

`AuditPlan` gains `annualPlanId String? @db.Uuid` (FK) and
`AnnualAuditPlan` gains `snapshot Json?`.

_How rows map (builder check, resolved):_ today `generateAnnualPlan` writes one
`AuditPlan` row (`Q1_APR_JUN`) per year and appends engagements on every
commit with no dedupe. This increment changes commit mode to: create or reuse
the year's DRAFT `AnnualAuditPlan`, put each engagement in the `AuditPlan`
row for the quarter its planned start falls in (creating the row if missing,
all linked by `annualPlanId`), and on a repeat commit against a DRAFT delete
that draft's still-PLANNED engagements before regenerating (no duplicates).
On **submit**, the server writes `snapshot`: per engagement, branch code and
name, quarter, planned dates, RAM score and frequency. The snapshot is what
the CAE approves, what "Export for Board" prints for any version, and what
stays readable after the version is superseded.

State machine `src/lib/annual-plan-state-machine.ts` (pure, typed like
`engagement-state-machine.ts`):

| From → To                              | Who                | Guard                                 |
| -------------------------------------- | ------------------ | ------------------------------------- |
| DRAFT → SUBMITTED                      | AUDIT_MANAGER, CAE | plan has ≥1 engagement                |
| SUBMITTED → DRAFT (return)             | CAE                | reason required                       |
| SUBMITTED → APPROVED                   | CAE                | actor ≠ submittedById (maker-checker) |
| APPROVED → BOARD_APPROVED              | CAE                | resolution ref + date required        |
| BOARD_APPROVED / APPROVED → SUPERSEDED | system, on revise  | —                                     |

"Approved" for the gate means `APPROVED` or `BOARD_APPROVED`.

**Revise:** "Revise plan" on an APPROVED/BOARD_APPROVED version creates
version n+1 as DRAFT, repoints the quarter rows to it, marks the old
version SUPERSEDED (its snapshot is kept). Engagements already past PLANNED are untouched; PLANNED ones wait
for the new version's approval.

**Generation:** `generateAnnualPlan` (commit mode) creates or reuses the DRAFT
`AnnualAuditPlan` for the year and links the quarter rows. Commit on a year
whose current version is approved is refused with "Revise the plan first".

**Gate:** add `annualPlanApproved: boolean` to `EngagementContext`; prerequisite
on `PLANNED → TEAM_ASSIGNED`: true when `auditType = "SURPRISE"`, when the
quarter plan has no `annualPlanId`, or when the annual plan is approved.
The null-`annualPlanId` case is deliberate: it is how ad-hoc engagements
(created on `audit-execution/create`, outside the generator) stay ungated, as
agreed with the user. The engagement header labels such engagements "Ad hoc".
Refusal text: "The annual audit plan for FY {fy} is not approved yet."

**Permissions:** new `audit_plan:submit` (AUDIT_MANAGER, CAE),
`audit_plan:approve` (CAE). Existing `audit_plan:read` holders see status.

**UI** (`(dashboard)/audit-plans`): a status strip above the plan —
`FY 2025-26 · v2 · Submitted by R. Rao on 3 Dec` — with the one action the
viewer may take (Submit / Return / Approve / Record ACB approval / Revise),
plus a version history list. "Export for Board" downloads the plan as XLSX via
the existing `src/lib/excel-export` helpers.

**Notifications:** submit → CAE users; return/approve → submitter.

**Migration:** one Prisma migration (the repo applies schema with
`prisma migrate deploy`; tests use `db push`) plus the RLS/trigger updates in
`prisma/sql` via the generator (`pnpm docs:reference` writes
`070_rls_policies.sql` and `rls-tables.ts`). **No data backfill:** the app is
not deployed and `db:seed` wipes tenants. Seeds (`prisma/seed.ts`,
`seed:lifecycle`) create a `BOARD_APPROVED` v1 per seeded year so seeded
engagements are not blocked.

### 2. Pre-audit data requisition

Models:

- `DataRequisition`: `id, tenantId, engagementId (unique), status
RequisitionStatus, dueDate (Date), sentById?, sentAt?, createdById,
createdAt, updatedAt`.
  `enum RequisitionStatus { DRAFT SENT CLOSED }`
- `DataRequisitionItem`: `id, tenantId, requisitionId, sortOrder, title,
description?, status RequisitionItemStatus, branchRemark?, respondedById?,
respondedAt?, reviewRemark?`.
  `enum RequisitionItemStatus { REQUESTED SUBMITTED NOT_AVAILABLE ACCEPTED RETURNED }`
- `Evidence` gains `requisitionItemId String?` (same polymorphic pattern as
  `actionPointId`); `UploadPurpose` gains `REQUISITION_ITEM`.
- Template: stored in `tenant.settings.requisitionTemplate` (array of
  `{title, description}`), seeded from
  `src/data/seed/requisition-template.json` (≈15 standard items: trial balance,
  loan ledger extract, SMA/NPA list, register list, cash balance book, staff
  list, locker register, etc.). Admin edits it on `settings` (new
  "Requisition template" panel; `settings:manage`).

Flow:

1. Lead auditor / Audit Manager opens the engagement's **Requisition** tab
   (new tab in `audit-execution/[engagementId]`), clicks "Start from
   template", edits/adds/removes items, sets due date, **Send**. Send is
   allowed while the engagement is PLANNED or TEAM_ASSIGNED; locks the item
   list except adding items. Notifies the branch's Branch Head(s) in-app and
   by email (new `NotificationType.REQUISITION_SENT` + React Email template).
   A requisition needs `engagement.branchId`; branch-less engagements show the
   tab disabled with the reason.
2. Branch Head sees it under `auditee` (new "Requisitions" list +
   detail page): per item, attach files and mark **Submitted**, or mark
   **Not available** with a remark.
3. Auditor marks each submitted item **Accepted** or **Returned** (remark
   required; returned items go back to the branch). Close requisition when
   every item is ACCEPTED or NOT_AVAILABLE.
4. `engagement-readiness.ts` and the pre-audit profile show
   "Requisition: 9 of 15 received" (not a hard gate).

Permissions: `requisition:manage` (LEAD_AUDITOR, AUDIT_MANAGER, CAE),
`requisition:respond` (BRANCH_HEAD only; the legacy AUDITEE role is not
given it), `requisition:read` (team roles).
Branch Heads see only requisitions for branches in their
`UserBranchAssignment`.

### 3. In-app notification bell

Model `InAppNotification`: `id, tenantId, recipientId, type (String),
title, body?, href?, readAt?, createdAt`. Index `(recipientId, readAt,
createdAt)`.

Write path: one helper `createInAppNotification(tx, {...})` in
`src/data-access/in-app-notifications.ts` that takes the caller's transaction.
Called from:

- `createNotification` in `src/data-access/notifications.ts` (the live path:
  `auditee.ts`, `observations/transition.ts` call it), inside its existing
  `withAuditedMutation` transaction. `queueNotification` has no callers and is
  left alone; the email-preference check never suppresses the in-app row;
- each direct `notificationQueue.create/createMany` site
  (`run-escalation-job.ts`, `deadline-reminder.ts`, `overdue-escalation.ts`,
  `rbia-overdue-escalation.ts`, `verify-audit-chain.ts`), inside the same
  transaction. Not for `WEEKLY_DIGEST`/`BULK_DIGEST` (email summaries only).
- the new events. Plan-approval events are **in-app only** (no new email
  type); requisition send is in-app + email (above).

Title/href are built per type by a pure `src/lib/notification-copy.ts` (one
entry per `NotificationType` plus the new event strings), unit-tested.

Read path: route handler `GET /api/notifications?cursor=` (recipient = session
user, RLS + explicit where) returning unread count + latest 20; server actions
`markNotificationRead(id)` and `markAllNotificationsRead()`.

Bell: client component polling every 60 s (and on window focus), badge with
unread count (capped "9+"), popover list (title, relative time, unread dot),
click marks read and navigates to `href`, "Mark all read". The existing
`aria-label="{count} notifications"` bug is fixed with the real count.
Retention: a weekly pg-boss job deletes read rows older than 90 days.

## Testing

- Unit: annual-plan state machine (every transition, maker-checker, guards);
  engagement gate prerequisite; notification copy; requisition status rules.
- Integration (throwaway DB): generate → submit → approve → board-approve →
  revise; gate blocks/unblocks; RLS isolation for the four new tables;
  in-app row written even with email disabled; requisition round trip with
  evidence.
- E2E: one Playwright spec per feature (`@smoke` on the plan-approval one).
- Locally: `pnpm lint`, `pnpm tsc --noEmit`, `pnpm test:unit`,
  `pnpm docs:check`, `SKIP_ENV_VALIDATION=1 pnpm build`. Integration and E2E
  cannot run in an AI session (CLAUDE.md: `db push --force-reset` is blocked),
  so CI's `integration-test` and `e2e-smoke` jobs are the gate for those.

## Build order

1. Foundation (one commit): all schema changes, migration + backfill SQL,
   RLS/audit-trigger list updates, permission keys, `prisma generate`.
2. In parallel, on separate worktrees from the foundation commit:
   A plan approval · B requisition · C notification bell.
   A and B call C's `createInAppNotification` through a stub signature fixed
   in the foundation commit.
3. Merge A, B, C; full verification; PR.

## Left to the builder

- Exact component layout within DESIGN.md rules.
- Wording of the default requisition template items.
- Whether "Export for Board" reuses the analytics export or a new sheet builder.
- Pagination details of the notification popover.
