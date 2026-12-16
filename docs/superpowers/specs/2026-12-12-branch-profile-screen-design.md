# Branch profile screen — design

Date: 2026-12-12 (revised 2026-12-14). Status: awaiting nc's approval.
Follow-up §9 item 5 of `2026-12-09-content-pack-library-design.md`;
stacked on PR #231 (`feat/content-pack-library`).

## Intent

Let a system admin record what each branch does, so that the library
modules gated on it reach the branches they are meant for when an
engagement is created. The six fields already exist on `Branch` and drive
`evaluateApplicability`, but nothing in the app sets them (only
`prisma/seed.ts`), so on a real tenant every gated module applies to no
branch:

| Field              | Library modules it brings in                                        |
| ------------------ | ------------------------------------------------------------------- |
| `hasForex`         | FX-ADB, FX-REM, FX-TRD, FX-NRI                                      |
| `hasCurrencyChest` | CCH-OPS, CCH-NOT, CCH-SEC                                           |
| `hasGovtBusiness`  | GOV-TAX, GOV-SSS, GOV-PEN, GOV-SSC                                  |
| `hasLockers`       | LKR-OPS                                                             |
| `hasAtm`           | ATM-OPS                                                             |
| `loanProducts`     | CRD-TL, CRD-CC, CRD-GL, CRD-VEH, CRD-PER, CRD-MSE, CRD-LAD, CRD-NFB |

The screen does **not** make any core area swappable. The 11 scraped core
areas stay on until core 2.0.0 (library design §3, decided 2026-12-12), so a
wrong or blank profile only means a library module is not selected for a
branch. No core area drops out.

## Goals, non-goals, anti-goals

Goals

- An admin sets the five flags and the loan products per branch, from the
  existing Admin → Branch Profiles page.
- The branch table shows each branch's business lines at a glance.

Non-goals

- A "profile confirmed" stamp. It existed only to guard core-area swaps,
  which are off the table until core 2.0.0. Revisit then.
- Capturing the profile in the onboarding Excel upload. Follow-up.
- Changing existing engagements. Modules are selected and statements
  materialised when an engagement is created; a profile change affects new
  engagements only. The dialog says so.
- New permissions: the page and action stay on `admin:system`.

Anti-goals

- Accepting a loan product token the packs do not use, or silently dropping
  one: the vocabulary is one list, checked against the packs.

## Approaches considered

| Approach                                                                    | Trade-off                                                                                      | Outcome                                                                                |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Confirmed profiles: gated replacements count once every branch is confirmed | Needed only if gated modules could replace core areas                                          | Chosen 2026-12-12, then dropped on 2026-12-14 when the 11 swaps were removed from #231 |
| Trust the profiles / warn on switch-off                                     | Same: about swaps                                                                              | Rejected with the swaps                                                                |
| **Plain profile editing in the existing dialog**                            | No migration, smallest change; profiles can be wrong, which costs only a missed library module | **Chosen by nc, 2026-12-14**                                                           |

## Design

**Vocabulary.** `src/lib/branch-profile.ts` exports `LOAN_PRODUCTS`, the
tokens from library design §4 with labels: `HOUSING` (Housing), `GOLD`
(Gold), `TERM` (Term loans), `CC_OD` (Cash credit / overdraft), `VEHICLE`
(Vehicle), `PERSONAL` (Personal), `MSME` (MSME), `LAD` (Loans against
deposits), `NFB` (Non-fund-based: guarantees and LCs). A unit test checks
that every `loanProducts: { contains: X }` in `packs/*/modules.yaml` names a
token in the list.

**Action.** Extend `updateBranchProfile` in
`src/actions/admin/manage-branch.ts` with optional `hasForex`,
`hasCurrencyChest`, `hasGovtBusiness`, `hasLockers`, `hasAtm` (booleans)
and `loanProducts` (array of known tokens, de-duplicated, stored in
`LOAN_PRODUCTS` order). It keeps its existing guard (`admin:system`),
tenant check, `withAuditedMutation(…, "branch.updated", …)` and
"only fields present are written" behaviour. Engagement creation reads the
branch fresh (`create-engagement.ts`), so no extra revalidation is needed.

**Page.** `/admin/branches` selects the six fields. The table gains a
**Business lines** column: the set flags and loan products as short badges
(for example "Forex · Lockers · Gold, MSME"), or a muted "None recorded".
The edit dialog gains a **Business lines** section below the existing
fields: five switches and a group of loan product tick boxes, saved by the
dialog's existing Save button, with the help text "Applies to engagements
created from now on." Follow `DESIGN.md`.

## Tests

- Unit: the vocabulary against the pack YAML; the action's schema accepts
  known tokens, rejects an unknown one, de-duplicates and orders.
- Integration: saving the business lines writes the six fields and an
  audit row; a new engagement for that branch then auto-selects a gated
  module whose pack is installed and switched on (for example LKR-OPS
  with `hasLockers`), and does not for a branch without it.
- E2E smoke if the harness allows: edit a branch's business lines and see
  the column change.

## Constraints

- CLAUDE.md invariants: tenant from session; audited writes through
  `withAuditedMutation`; actions return `{ success, data } | { success:
false, error }`; `pnpm docs:reference` after the action change.
- Stacked on #231; merging needs nc's approval (outside the approved plans).

## Left to the builder

- Component structure of the dialog section and the badge styling.
- Whether the column truncates long product lists.
