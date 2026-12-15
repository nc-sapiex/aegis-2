# Branch Profile Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a system admin set each branch's business lines (five flags and loan products) on Admin → Branch Profiles, so branch-gated library modules are auto-selected for the right branches.

**Architecture:** A pure vocabulary module (`src/lib/branch-profile.ts`) owns the loan product tokens and the labels. The existing `updateBranchProfile` action gains six optional fields, keeping its partial-update semantics. The existing page and table/dialog gain a "Business lines" column and dialog section. No schema change.

**Tech Stack:** Next.js App Router, server actions, Prisma (RLS via `prismaForTenant`), Zod, Vitest (unit + integration), shadcn/ui (`Switch`, `Checkbox`, `Badge`).

**Spec:** `docs/superpowers/specs/2026-12-12-branch-profile-screen-design.md`

Branch: `sapiex/confident-cerf-nx5da4` (PR #234), stacked on #231.

## Global Constraints

- Tenant id from `getRequiredSession()` only; every query carries `where: { tenantId }`.
- Writes go through `withAuditedMutation(userActor(session), "branch.updated", …)`.
- Server actions return `{ success: true, data } | { success: false, error }`; never throw.
- Guard stays `admin:system` (page `requirePermission`, action `hasPermission`).
- Loan product tokens, in this order: `HOUSING`, `GOLD`, `TERM`, `CC_OD`, `VEHICLE`, `PERSONAL`, `MSME`, `LAD`, `NFB`.
- Labels, in the same order: Housing, Gold, Term loans, Cash credit / overdraft, Vehicle, Personal, MSME, Loans against deposits, Non-fund-based (guarantees and LCs).
- Flag labels: `hasForex` "Forex business", `hasCurrencyChest` "Currency chest", `hasGovtBusiness` "Government business", `hasLockers` "Safe deposit lockers", `hasAtm` "ATM".
- Copy never shows field names (DESIGN.md "Do not"). No tinted badges: outline `Badge` only.
- Dialog help text, exactly: "Applies to engagements created from now on."
- Empty column text, exactly: "None recorded".
- After the action change: `pnpm docs:reference`.

## Review Focus

1. **A zone-only save wipes business lines.** An action call without the six fields must leave them unchanged (Task 2 test `leaves business lines alone when they are not sent`).
2. **A stored token the vocabulary does not know** (seed data or a future pack) would vanish silently on save. The dialog lists it as "Not recognised, removed on save: X" (Task 3), and the action rejects unknown tokens rather than storing them (Task 2).
3. **Duplicate or out-of-order tokens** from the client are stored de-duplicated, in vocabulary order (Task 1 and Task 2 tests).
4. **Another tenant's branch id** returns "Branch not found." and writes nothing (Task 2 test).
5. **A non-admin caller** gets "Permission denied." (Task 2 test).

---

### Task 1: Loan product vocabulary and labels

**Files:**

- Create: `src/lib/branch-profile.ts`
- Test: `src/lib/__tests__/branch-profile.test.ts`

**Interfaces:**

- Produces:
  - `LOAN_PRODUCTS: readonly { token: LoanProduct; label: string }[]`
  - `type LoanProduct = "HOUSING" | "GOLD" | "TERM" | "CC_OD" | "VEHICLE" | "PERSONAL" | "MSME" | "LAD" | "NFB"`
  - `isLoanProduct(token: string): token is LoanProduct`
  - `normalizeLoanProducts(tokens: readonly LoanProduct[]): LoanProduct[]`: de-duplicated, in `LOAN_PRODUCTS` order
  - `BUSINESS_LINE_FLAGS: readonly { field: BusinessLineFlag; label: string }[]`
  - `type BusinessLineFlag = "hasForex" | "hasCurrencyChest" | "hasGovtBusiness" | "hasLockers" | "hasAtm"`
  - `type BusinessLines = Record<BusinessLineFlag, boolean> & { loanProducts: string[] }`
  - `describeBusinessLines(b: BusinessLines): { flags: string[]; loanProducts: string[]; unknown: string[] }`: labels of the set flags in `BUSINESS_LINE_FLAGS` order, labels of the known loan products in vocabulary order, and the raw tokens that are not in the vocabulary

- [ ] **Step 1: Write the failing tests**

```ts
it("orders and de-duplicates loan products", () => {
  expect(normalizeLoanProducts(["MSME", "GOLD", "MSME"])).toEqual([
    "GOLD",
    "MSME",
  ]);
});
it("recognises only vocabulary tokens", () => {
  expect(isLoanProduct("GOLD")).toBe(true);
  expect(isLoanProduct("EDUCATION")).toBe(false);
});
it("describes business lines with labels and keeps unknown tokens apart", () => {
  expect(
    describeBusinessLines({
      hasForex: true,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: true,
      hasAtm: false,
      loanProducts: ["MSME", "XYZ", "GOLD"],
    }),
  ).toEqual({
    flags: ["Forex business", "Safe deposit lockers"],
    loanProducts: ["Gold", "MSME"],
    unknown: ["XYZ"],
  });
});
it("every loanProducts token used by a pack is in the vocabulary", () => {
  // Parse packs/*/modules.yaml with `yaml` (as library-packs.test.ts does),
  // collect every applicability.loanProducts.contains value, and expect the
  // list of those failing isLoanProduct to equal [].
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/lib/__tests__/branch-profile.test.ts`
Expected: FAIL, cannot resolve `../branch-profile`.

- [ ] **Step 3: Implement `src/lib/branch-profile.ts`** with the constants and labels from Global Constraints. Pure: no Prisma, no clock.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run src/lib/__tests__/branch-profile.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/branch-profile.ts src/lib/__tests__/branch-profile.test.ts
git commit -m "feat(branches): loan product vocabulary and business line labels"
```

### Task 2: Save business lines through `updateBranchProfile`

**Files:**

- Modify: `src/actions/admin/manage-branch.ts`
- Test: `src/actions/admin/__tests__/manage-branch.test.ts` (unit, mocks as in `src/actions/account-examination/__tests__/save-response.test.ts`)
- Test: `src/actions/admin/__integration__/branch-business-lines.test.ts` (integration; fixtures and `mockSessionModule` as in `src/actions/audit-execution/__integration__/tenant-refs.test.ts`)
- Regenerate: `docs/reference/` via `pnpm docs:reference`

**Interfaces:**

- Consumes: `isLoanProduct`, `normalizeLoanProducts`, `LoanProduct` (Task 1).
- Produces: `UpdateBranchProfileInput` gains optional `hasForex`, `hasCurrencyChest`, `hasGovtBusiness`, `hasLockers`, `hasAtm: boolean` and `loanProducts: LoanProduct[]`. Return shape unchanged: `{ success: true, data: null } | { success: false, error: string }`.

- [ ] **Step 1: Write the failing unit tests**

```ts
it("writes the six business-line fields, loan products ordered and de-duplicated", …
  // updateBranchProfile({ branchId, hasForex: true, hasCurrencyChest: false,
  //   hasGovtBusiness: false, hasLockers: true, hasAtm: false,
  //   loanProducts: ["MSME", "GOLD", "MSME"] })
  // expect tx.branch.update called with data containing
  //   { hasForex: true, hasLockers: true, …, loanProducts: ["GOLD", "MSME"] }
it("leaves business lines alone when they are not sent", …
  // updateBranchProfile({ branchId, zoneId: null })
  // expect update data to have no key among the six fields
it("rejects an unknown loan product and writes nothing", …
  // loanProducts: ["EDUCATION"] → { success: false, error: "Unknown loan product: EDUCATION" }
  // expect withAuditedMutation not called
it("refuses a caller without admin:system", …  // → "Permission denied."
it("refuses another tenant's branch", …        // findFirst → null → "Branch not found."
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/actions/admin/__tests__/manage-branch.test.ts`
Expected: the three business-line tests FAIL; the two existing-behaviour tests pass.

- [ ] **Step 3: Extend the schema and update in `manage-branch.ts`**

Add the six optional fields to `UpdateBranchProfileSchema`. `loanProducts` is `z.array(z.string())` refined with `isLoanProduct`; the first unknown token produces the message `Unknown loan product: <TOKEN>`. Spread each field into `data` only when `!== undefined`, matching the existing pattern; pass `loanProducts` through `normalizeLoanProducts`.

- [ ] **Step 4: Run unit tests to verify they pass**

Run: `pnpm exec vitest run src/actions/admin/__tests__/manage-branch.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Write the integration test**

```ts
it("saves business lines and writes a branch.updated audit row", …
  // as a SYSTEM_ADMIN session: updateBranchProfile({ branchId, hasLockers: true,
  //   loanProducts: ["GOLD"], …other flags false })
  // branch row: hasLockers true, loanProducts ["GOLD"]
  // auditLog rows where { tenantId, tableName: "Branch", recordId: branchId,
  //   actionType: "branch.updated" } → length 1
it("a new engagement then auto-selects a gated module for that branch only", …
  // fixture: an active AuditModule "LKR-OPS" with applicability { hasLockers: true };
  //   two branches, only the first saved with hasLockers: true
  // createEngagement for each branch (inputs as in tenant-refs.test.ts)
  // engagementModule rows: LKR-OPS present for the first, absent for the second
```

- [ ] **Step 6: Run the integration test**

Run (throwaway database, never one you keep): `pnpm test:integration src/actions/admin/__integration__/branch-business-lines.test.ts`
Expected: PASS (2 tests). If the agent consent gate blocks `--force-reset`, push and read CI's `integration-test` job instead, and say so; do not claim a local run.

- [ ] **Step 7: Regenerate reference docs and run the fast checks**

Run: `pnpm docs:reference && pnpm docs:check && pnpm tsc --noEmit && pnpm test:unit`
Expected: "Reference docs are up to date.", tsc exits 0, unit suite passes.

- [ ] **Step 8: Commit**

```bash
git add src/actions/admin docs/reference
git commit -m "feat(branches): save business lines from updateBranchProfile"
```

### Task 3: Business lines on the Branch Profiles page

**Files:**

- Modify: `src/app/(dashboard)/admin/branches/page.tsx` (select the six fields)
- Modify: `src/components/admin/branch-profile-table.tsx` (column and dialog section)
- Create: `src/components/admin/business-lines-fields.tsx` (the dialog section: five `Switch`es and the loan product `Checkbox` group; props `value: BusinessLines`, `onChange(next: BusinessLines)`)
- Test: `tests/e2e/branch-profile.spec.ts` (tag `@smoke`)

**Interfaces:**

- Consumes: `BUSINESS_LINE_FLAGS`, `LOAN_PRODUCTS`, `describeBusinessLines`, `BusinessLines` (Task 1); `updateBranchProfile` with the six fields (Task 2).

- [ ] **Step 1: Write the failing e2e test**

```ts
test("admin records a branch's business lines @smoke", async ({ page }) => {
  // log in as the seeded system admin (pattern from tests/e2e/smoke.spec.ts),
  // open /admin/branches, edit the first branch, switch on "Safe deposit lockers",
  // tick "Gold", Save;
  // expect that row's Business lines cell to contain "Safe deposit lockers" and "Gold".
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test:e2e:smoke --grep "business lines" --trace off`
Expected: FAIL, no "Safe deposit lockers" control. If the e2e stack cannot run here, note it and rely on Step 6 plus CI's `e2e-smoke`.

- [ ] **Step 3: Page select.** Add `hasForex`, `hasCurrencyChest`, `hasGovtBusiness`, `hasLockers`, `hasAtm`, `loanProducts` to the `db.branch.findMany` select, and to the table's `Branch` type.

- [ ] **Step 4: Column and dialog.**
  - Column "Business lines", placed after "Staff": `describeBusinessLines(b)` flags then loan products as outline `Badge`s; "None recorded" (muted) when both are empty.
  - Dialog: a "Business lines" heading below Staff Strength, then `<BusinessLinesFields>`, then the help text "Applies to engagements created from now on.". If `describeBusinessLines(...).unknown` is non-empty, show "Not recognised, removed on save: X, Y".
  - `openEdit` loads the six values, keeping only known tokens in the editable state. `handleSave` sends all six alongside the existing four.

- [ ] **Step 5: Run the e2e test to verify it passes**

Run: `pnpm test:e2e:smoke --grep "business lines" --trace off`
Expected: PASS.

- [ ] **Step 6: Check it in the real app**

Use the `run-aegis-2` skill: log in as the seeded admin, open `/admin/branches`, edit a branch, save business lines, and screenshot the dialog and the table row.
Expected: the switches and tick boxes show the saved values on reopening; the column shows the labels.

- [ ] **Step 7: Fast checks**

Run: `pnpm tsc --noEmit && pnpm lint && pnpm test:unit`
Expected: tsc exits 0; lint has 0 errors and no new warnings in the changed files; unit suite passes.

- [ ] **Step 8: Commit**

```bash
git add "src/app/(dashboard)/admin/branches/page.tsx" src/components/admin tests/e2e/branch-profile.spec.ts
git commit -m "feat(branches): business lines column and dialog section"
```
