# Branch profile screen with confirmation — design

Date: 2026-12-12. Status: approved approach (confirmed profiles), design
pending review. Builds on PR #231 (`feat/content-pack-library`); this is
follow-up §9 item 5 of `2026-12-09-content-pack-library-design.md`.

## 1. Intent

Banks need to record what each branch actually does: forex, currency chest,
government business, lockers, ATM, and which loan products it offers. Two
things depend on it:

1. Library modules gated on those fields (FX-\*, CCH-\*, GOV-\*, LKR-OPS,
   ATM-OPS, CRD-TL/CC/GL/VEH/PER/MSE/LAD/NFB) reach the branches they are
   meant for. Today no screen sets the fields (only `prisma/seed.ts` does),
   so on a real tenant those modules apply to no branch.
2. The 11 core areas whose only replacements are branch-gated (ATM,
   FEMA_COMPLIANCE, FOREIGN_EXCHANGE, GOLD_LOANS, GOVERNMENT_BUSINESS,
   GOVERNMENT_TRANSACTIONS, LOCKERS_SAFE_DEPOSIT, NON_FUND_BASED, PENSION,
   RETAIL_ASSETS, TRADE_FINANCE) can be switched off in favour of their
   library modules.

The failure to prevent: a core area is switched off, a branch that does that
business has a blank or wrong profile, and the area silently drops out of
that branch's engagements. Making the fields editable does not make them
correct, so a gated replacement counts only once every branch's profile has
been **confirmed** by an admin.

## 2. Goals, non-goals, anti-goals

Goals

- An admin can set the six profile fields per branch, and saving them
  records who confirmed the profile and when.
- A gated core area can be switched off only while every branch of the
  tenant has a confirmed profile (and the existing rules hold: every
  replacement installed and on).
- The module admin page says why a gated core area cannot be switched off
  yet and how far the bank has got ("9 of 12 branch profiles confirmed").

Non-goals

- Capturing the profile in the onboarding Excel upload. Follow-up.
- Changing engagements that already exist. Statements are materialised at
  engagement creation (`create-engagement.ts`); a profile change affects new
  engagements only. The edit dialog says so.
- Per-field confirmation, profile history UI, or periodic re-confirmation.
  The audit log already records every change (`Branch` is audited).
- New permissions. The page and action stay on `admin:system`.

Anti-goals (a failure even if it works)

- Any path by which a core area ends up off while some branch's profile is
  unconfirmed.
- A confirmation that is set without an admin having saved the business-lines
  section for that branch (no bulk "confirm all" button, no default-true).

## 3. Approaches considered

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| Trust the profiles: gated replacements count once the screen exists | Simplest; blank profiles reopen the failure in §1 | Rejected |
| **Confirmed profiles**: gated replacements count only while every branch is confirmed | One migration and some UI; the guarantee is enforced | **Chosen by nc, 2026-12-12** |
| Warn and confirm on switch-off, with a coverage count and a logged reason | Lighter; relies on someone reading the number | Rejected |

## 4. Design

### 4.1 Data

`Branch` gains two nullable columns (one migration, additive):

- `profileConfirmedAt DateTime?`
- `profileConfirmedById String? @db.Uuid` → `User`, `onDelete: SetNull`,
  so deleting the user keeps the branch confirmed (the audit log still
  names who confirmed it).

A branch is **confirmed** when `profileConfirmedAt` is not null.

Seeds (`prisma/seed.ts` and any seed that sets profile fields) stamp the
branches they profile as confirmed, so demo tenants can exercise the swap.

### 4.2 Loan product vocabulary

One exported constant, e.g. `LOAN_PRODUCTS` in `src/lib/branch-profile.ts`,
holding the tokens from library design §4 with their labels: `HOUSING`
(Housing), `GOLD` (Gold), `TERM` (Term loans), `CC_OD` (Cash credit /
overdraft), `VEHICLE` (Vehicle), `PERSONAL` (Personal), `MSME` (MSME), `LAD`
(Loans against deposits), `NFB` (Non-fund-based: guarantees and LCs). The
action validates against it; the dialog renders from it; a unit test checks
that every `loanProducts: { contains: X }` in `packs/*/modules.yaml` uses a
token in the list.

### 4.3 Saving a profile

A new server action, `updateBranchBusinessLines` (in
`src/actions/admin/manage-branch.ts`, beside `updateBranchProfile`):

- Input: `branchId`, the five booleans, `loanProducts` (array of known
  tokens, de-duplicated). All six are required: the section is saved whole.
- Guard `admin:system`; tenant from session; branch ownership check.
- One `withAuditedMutation(actor, "branch.profile_confirmed", …)` that
  writes the six fields plus `profileConfirmedAt = now`,
  `profileConfirmedById = session user`. The new action type is added
  wherever audited action types are declared.
- Returns `{ success, data } | { success: false, error }`.

`updateBranchProfile` (zone, category, size, staff) is unchanged and does
not touch confirmation.

### 4.4 The replacement rule

In `src/lib/module-replacement.ts` (pure), the functions that decide what
counts as a replacement take a tenant-level context:

```ts
type ReplacementContext = { branchProfilesConfirmed: boolean };
```

A module counts as a replacement of a core code when it is installed,
declares the code in `replaces`, and either applies to every branch
(`applicability` is `{}`) or `branchProfilesConfirmed` is true.
`checkModuleToggle`, `replacementsOf` and `coreModulesToRestore` take the
context. When a core module cannot be switched off only because profiles are
unconfirmed, the refusal says so: "GOLD_LOANS can be switched off once every
branch profile is confirmed (9 of 12 confirmed). CRD-GL applies only to
branches whose profile includes it."

`branchProfilesConfirmed` = the tenant has at least one branch and every
branch has `profileConfirmedAt` set. Computed in the DAL by one count query,
inside the same transaction and after `lockTenantModules` wherever the rule
is checked (toggle, install, uninstall).

### 4.5 Keeping the invariant when branches change

The invariant: no core module is off while it relies on a gated replacement
and some branch is unconfirmed. Ways it could break, and what handles each:

- **A new branch is created.** Today branches are created only by
  onboarding (`src/data-access/onboarding.ts`), before any module can be
  switched off. Any branch-creation path must run the restore step
  (`restoreCoreModules`, now context-aware) in the same transaction. A
  discipline test fails if `branch.create`/`createMany`/`upsert` appears in
  `src/` outside an allowlist of call sites that also call the restore step.
- **A profile is unconfirmed.** There is no path to clear
  `profileConfirmedAt`; none is added.
- **A branch's lines change after confirmation** (e.g. GOLD removed). This
  is the profile working as intended: that branch no longer gets gold-loan
  statements because it has none. Saving re-stamps the confirmation.

### 4.6 Screens

Admin → Branch Profiles (`/admin/branches`):

- Table gains a **Profile** column: "Confirmed 12 Dec 2026" or a muted
  "Not confirmed". A filter toggle shows unconfirmed branches only. The page
  header shows "9 of 12 branch profiles confirmed".
- The edit dialog gains a **Business lines** section: five switches (Forex,
  Currency chest, Government business, Lockers, ATM) and loan product tick
  boxes from §4.2, with its own Save button ("Save and confirm profile").
  Help text: "Changes apply to engagements created from now on." It shows
  who confirmed the profile and when.

Module admin (`/settings/modules`):

- A gated core area with replacements, while profiles are unconfirmed:
  checkbox disabled, line "Needs every branch profile confirmed (9 of 12)"
  linking to `/admin/branches`.
- Once all are confirmed: behaves like any replaceable core area ("Replaced
  by …", checkbox enabled).

Follow `DESIGN.md` (tokens, named patterns, do-not list).

## 5. Tests

- Unit (pure): the rule with and without confirmation; the refusal message;
  `coreModulesToRestore` restoring a gated core area when confirmation is
  false; loan-product vocabulary vs pack YAML.
- `library-packs.test.ts`: the pinned 11-area list now reads "replaceable
  only once branch profiles are confirmed".
- Discipline: branch creation call sites run the restore step.
- Integration: saving business lines stamps confirmation and writes the
  audit row; a gated core area refuses to switch off with one unconfirmed
  branch and allows it with all confirmed; creating a branch through the
  allowlisted path while a gated core area is off switches it back on.
- E2E smoke (if the harness allows): edit a branch's business lines and see
  the Profile column change.

## 6. Constraints

- CLAUDE.md invariants: tenant from session only; audited writes through
  `withAuditedMutation`; pure rule in `src/lib` with a test beside it; server
  actions never throw; `pnpm docs:reference` after the schema and action
  changes.
- Stacked on #231. If #231 changes before merge, rebase this work onto it.
- Merging needs nc's approval (outside the approved plans).

## 7. Left to the builder

- Component structure inside the dialog, and whether the business-lines
  section is a second dialog tab or a section below the existing fields.
- The exact audited action type name, following the existing naming.
- Whether the confirmed count is fetched by the page or by the DAL view.
