# Plan: SDD module wave (M8–M20) built in parallel

Approved under nc's /goal delegation on 2026-12-09 ("parallely develop all
other modules too"). Source: RBIAS SDD v3.0. Each module is built **from the
SDD and aegis-2's own tree**. AEGIS 1.x is not a port source (standing rule,
2026-09-16). Every module sits behind a feature flag from
`src/lib/module-flags.ts`, so merging enables nothing for a tenant until the
flag is set.

## Workstreams (one agent, one worktree, one branch each)

| Branch                         | SDD pages    | Scope                                                                                                                                                                                                | Flag                  |
| ------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `feat/sdd-risk-register`       | 42–43, 58–59 | M8 risk register, KRIs, risk–audit linkage, what-if; M14 unified audit universe (entities beyond branches, periodicity per audit type, RBI periodicity compliance)                                   | `risk_register`       |
| `feat/sdd-control-library`     | 44–45        | M9 control library, test procedures, work programs generated per engagement, control effectiveness analytics                                                                                         | `control_library`     |
| `feat/sdd-issues`              | 49–50        | M12 unified issues (multi-source), action plans, milestones, partial closure, Board consolidation view                                                                                               | `issues`              |
| `feat/sdd-quality`             | 55–56        | M13 QA self-assessments, gap analysis, IA effectiveness KPIs                                                                                                                                         | `quality`             |
| `feat/sdd-concurrent-audit`    | 60           | M15 scope templates, rapid entry workbench, serious-irregularity escalation, de-dup against RBIA findings                                                                                            | `concurrent_audit`    |
| `feat/sdd-irac`                | 61           | M16 CBS CSV ingestion, pure IRAC classification and provisioning engine, deviations → exceptions, branch dashboard                                                                                   | `irac`                |
| `feat/sdd-treasury`            | 62, 66       | M17 investment register, SGL/CSGL reconciliation, broker limits, non-SLR caps, HTM/AFS/HFT, quarterly certification; inter-bank exposure monitoring                                                  | `treasury`            |
| `feat/sdd-is-audit`            | 63           | M18 application inventory, IS checklist engine, vendor risk, DR drill tracking, gap analysis                                                                                                         | `is_audit`            |
| `feat/sdd-regulatory-hub`      | 64           | M19 multi-source observation tracker (RBI inspection, statutory, concurrent, internal), para-to-issue mapping, ATR workflow, ageing                                                                  | `regulatory_hub`      |
| `feat/sdd-governance`          | 67–68        | M20 committees and meetings, ACB agenda builder with auto-packs, Board review calendar, policy library with versions and review reminders                                                            | `governance`          |
| `feat/sdd-risk-mis`            | 65, 69–70    | Housekeeping KPIs, RBI inspection support pack (9 components), RMC/Board risk MIS dashboards                                                                                                         | `risk_mis`            |
| `feat/sdd-continuous-auditing` | 46–47        | M10 CSV/file data ingestion with schema validation, configurable rule engine (pure), data exceptions table and triage UI, monitoring dashboard                                                       | `continuous_auditing` |
| `feat/sdd-ai-analytics`        | 48           | M11 statistical anomaly detection (pure, no external API), similar-observation suggestions (TF-IDF, pure), predictive branch-risk score from history; smart-suggestions sidebar in observation entry | `ai_analytics`        |

Live CBS/LOS connectors, SSO/SCIM, PWA/offline and websocket collaboration
stay out of this wave (no customer system to connect to yet).

## Shared rules for every workstream

1. Follow `CLAUDE.md` invariants and `DESIGN.md`. Feature order: schema →
   pure logic + tests → DAL → server actions (`withAuditedMutation`) → pages
   (`requirePermission` then `requireFeature`) → nav entry.
2. **Schema:** prefer existing models (most M8–M20 models already exist in
   `schema.prisma`). New models/fields go in a block headed
   `// ─── <module> (sdd wave) ───` at the end of the file; add back-relations
   on `Tenant`/`User`/`AuditEngagement` as needed. **No migrations** and no
   edits to the audit-trigger lists: the integrator generates one migration
   and attaches triggers after merge. List tables that should be audited in
   your report.
3. **Permissions:** reuse existing keys in `src/lib/permissions.ts`. New keys
   are appended at the end of the union and grants, in a block commented with
   the module name.
4. **Nav:** add the module's entry in `src/components/layout/app-sidebar.tsx`,
   shown only when the permission holds and the flag is enabled (pass enabled
   flags from the server layout; see how the layout feeds the sidebar).
5. **Pure engines** (`src/lib/<module>-engine.ts`): no Prisma, no clock, test
   beside each.
6. **Notifications:** `createInAppNotification(tx, …)` inside the same
   transaction.
7. No database commands, no dev server, no push. Integration tests and one
   Playwright spec per module are written, not run (CI runs them).
8. Do not commit `docs/reference/`; the integrator regenerates it.
9. Verify: `pnpm tsc --noEmit`, `pnpm lint` (0 errors), `pnpm test:unit`,
   `pnpm exec prettier --check src`.

## Integration

Merge order: core-cycle gaps first, then workstreams one at a time;
regenerate client, migration, triggers, RLS and `docs/reference` after each
schema-touching merge; full local verification; one PR per batch to `main`
with CI green.
