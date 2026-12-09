# Plan: core-cycle gaps (plan approval, data requisition, notification bell)

Spec: `docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md`.
Approved under nc's /goal delegation on 2026-12-09 ("build the software as per
the SDD", "extend aegis-2", "goal should drive the decisions"). Branch
`feat/core-cycle-gaps`; one PR to `main`.

## Task 0: Foundation (single commit, done before 1–3 start)

- `schema.prisma`: `AnnualAuditPlan` + `AnnualPlanStatus`; `AuditPlan.annualPlanId`;
  `DataRequisition`, `DataRequisitionItem` + enums; `Evidence.requisitionItemId`;
  `UploadPurpose.REQUISITION_ITEM`; `NotificationType.REQUISITION_SENT`;
  `InAppNotification`. Back-relations on `Tenant`, `User`, `AuditEngagement`.
- Prisma migration `prisma/migrations/<ts>_core_cycle_gaps/migration.sql`
  generated with `prisma migrate diff` from the previous schema.
- Audit trigger lists (three places) gain `AnnualAuditPlan`, `DataRequisition`,
  `DataRequisitionItem`. `pnpm docs:reference` regenerates RLS + reference docs.
- Permission keys: `audit_plan:submit`, `audit_plan:approve`,
  `requisition:manage|respond|read` with role grants per spec.
- Stub `src/data-access/in-app-notifications.ts` exporting
  `createInAppNotification(tx, { tenantId, recipientId, type, title, body?, href? })`
  (real implementation, tiny) so Tasks 1 and 2 can call it.
- `pnpm db:generate`, `tsc`, `test:unit` green.

## Task 1: Annual plan approval (agent A, worktree)

Pure `src/lib/annual-plan-state-machine.ts` + tests; engagement gate in
`engagement-state-machine.ts` + tests and context wiring in
`transition-engagement-status.ts`; generator changes (quarter rows, dedupe,
DRAFT annual plan); DAL `src/data-access/annual-plans.ts`; actions
`src/actions/audit-plans/{submit,return,approve,record-board-approval,revise}-annual-plan.ts`;
XLSX export of the snapshot; status strip + history on `(dashboard)/audit-plans`;
seeds create BOARD_APPROVED v1; in-app notifications; integration test;
e2e spec (`@smoke`).

## Task 2: Data requisition (agent B, worktree)

Template JSON + settings panel; pure status rules `src/lib/requisition-rules.ts`

- tests; DAL `src/data-access/requisitions.ts`; actions
  `src/actions/requisitions/*`; Requisition tab on the engagement; auditee list +
  detail with evidence upload (`REQUISITION_ITEM` purpose through the existing
  upload-intent flow); readiness count; `REQUISITION_SENT` email template;
  in-app notifications; integration test; e2e spec.

## Task 3: Notification bell (agent C, worktree)

Pure `src/lib/notification-copy.ts` + tests; in-app writes in
`createNotification` and the five direct queue sites; `GET /api/notifications`;
mark-read actions; bell client component in `top-bar.tsx`; retention job;
integration test (row written with email disabled; tenant isolation); e2e spec.

## Task 4: Merge and verify

Merge A, B, C into `feat/core-cycle-gaps`; resolve `permissions.ts`,
`docs/reference` conflicts by regenerating; run lint, tsc, unit, docs:check,
build; push; open PR; CI green (integration + e2e). Merge per CLAUDE.md merge
authority (in scope of this approved plan).
