# RAM Risk Matrix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rate each branch from a business-by-control risk matrix, with a trend for each risk.

**Architecture:** A new pure module owns levels, matrix, trend, frequency and ranking. The compute action stores the result on `RamAssessment`; approval publishes the rating to `Branch`. Every other reader calls one shared `branchRiskRating` helper.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL 16, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-13-ram-risk-matrix-design.md

## Global Constraints

- Pure engine: no Prisma, no clock, test beside it.
- Writes go through `withAuditedMutation`; every query carries `tenantId`.
- Ratings are `LOW | MEDIUM | HIGH | VERY_HIGH | EXTREMELY_HIGH`; users see "Very High", never `VERY_HIGH`.
- Screens follow DESIGN.md: state is ink and words, no tinted backgrounds.
- Integration and E2E only against the disposable database on port 55010.

## Review Focus

- A bank with no active control (or business) parameter: compute refuses with a clear message.
- An assessment computed before this change: approval refuses and asks to compute again.
- Earlier approved assessment without stored group scores: trend is worked out from its saved parameter scores.
- A gap year, or a later year already approved: compare with the latest earlier year only.
- Branch with a cached score but no rating: plan, heatmap and simulator agree on today's rating.

### Task 1: Pure engine

**Files:** Create `src/lib/ram-risk-matrix.ts`, `src/lib/__tests__/ram-risk-matrix.test.ts`. Modify `src/lib/ram-engine.ts` (drop `computeRam`, `computeRamWithUplift`) and its test.

**Produces:**
- `RiskLevel`, `RiskRating`, `RiskTrend`, `RISK_MATRIX`, `RISK_RATING_LABELS`, `RISK_TREND_LABELS`, `RISK_RATINGS`
- `computeGroupScores(scores: RamGroupScoreInput[]): { businessRiskScore: number; controlRiskScore: number }`
- `computeRamMatrix(input: { scores; repeatUplift?; previous?: { year; businessRiskScore; controlRiskScore } | null }): RamMatrixResult`
- `deriveRiskTrend(current: number, previous: number | null): RiskTrend | null`
- `ratingFrequency(rating: RiskRating): number`
- `branchRiskRating(branch: { ramRating: string | null; ramScore: number | null }): RiskRating`
- `planningRank(rating: RiskRating, riskIncreasing: boolean): number`

- [ ] Failing tests: all nine cells; 1.5/4.5 gives HIGH; levels at 2.49, 2.5, 3.5, 3.51; trend at ±0.24, ±0.25 and null; uplift moves control only and caps at 5; missing group throws; frequencies; fallback rating; rank
- [ ] Implement, run `pnpm vitest run src/lib/__tests__/ram-risk-matrix.test.ts`, commit

### Task 2: Schema, compute, approve

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261213000000_ram_risk_matrix/migration.sql`, `src/actions/ram/compute-assessment.ts`, `src/actions/ram/approve-assessment.ts`, their tests, new `src/actions/ram/__integration__/ram-matrix.test.ts`, `scripts/seed-full-audit-lifecycle.ts`.

**Produces:** `RamAssessment.{businessRiskScore, controlRiskScore, rawControlRiskScore, businessRiskLevel, controlRiskLevel, businessRiskTrend, controlRiskTrend, trendComparedToYear}`, all nullable; `Branch.ramRating String?`, `Branch.ramRiskIncreasing Boolean @default(false)`. `riskCategory` holds the matrix rating.

- [ ] Failing unit tests for compute (stores levels, compares with the latest earlier approved year) and approve (publishes rating, refuses a pre-matrix result)
- [ ] Implement, then an integration test: two years, compute and approve by different users, trend stored, branch updated, old assessment untouched
- [ ] Commit

### Task 3: Plan, heatmap, simulator, export

**Files:** `src/data-access/audit-plans.ts`, `src/data-access/analytics.ts`, `src/data-access/annual-plans.ts`, `src/lib/annual-plan-snapshot.ts`, `src/app/api/exports/annual-plan/route.ts`, `src/actions/audit-plans/simulate-plan.ts`, their tests and components.

- [ ] Failing tests: plan sorts by rank then date; simulator maps a rating to a frequency; snapshot rows carry `ramRating`, and old snapshots without it still export
- [ ] Implement, commit

### Task 4: Screens

**Files:** `src/components/ram/*`, `src/app/(dashboard)/ram/**`, `src/components/pre-audit/branch-profile.tsx`, `src/data-access/pre-audit-profiling.ts`, `src/components/audit-execution/engagement-form.tsx`.

- [ ] Component test for the matrix (marks one cell, names the rating in text); profile scores use `computeGroupScores`
- [ ] Implement, commit

### Task 5: Verify

- [ ] `pnpm docs:reference`, `pnpm tsc --noEmit`, `pnpm lint`, `pnpm test:unit`, `pnpm test:integration`, build, core-cycle E2E, then view the screens in the running app
