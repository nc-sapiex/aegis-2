import { test, expect, type Page } from "@playwright/test";

/**
 * Annual plan approval through the real UI (core-cycle gaps §1). Tagged
 * @smoke.
 *
 * generate → submit (Audit Manager) → approve (CAE, a different person) →
 * record ACB approval → revise to v2.
 *
 * Runs in the `core` project only (playwright.config.ts CORE_CYCLE_SPECS):
 * it mutates the database and switches identity, so the five role projects
 * must not replay it. File order puts it before core-cycle.spec.ts, so it
 * drives NEXT fiscal year's plan and never touches the current year that
 * core-cycle commits.
 *
 * Identities (tests/auth.setup.ts): deepa.rao is AUDIT_MANAGER only and
 * drafts/submits; priya.sharma is CAE + AUDIT_MANAGER and approves. Priya
 * did not submit, so maker-checker lets her approve. (Priya is tenant A's
 * only CAE, so no other pairing passes maker-checker.)
 *
 * DEPENDENCY: /audit-plans is guarded by `audit_plan:read`, which
 * AUDIT_MANAGER does not hold in src/lib/permissions.ts today. The "as audit
 * manager" block fails until AUDIT_MANAGER is granted `audit_plan:read`.
 *
 * Seed chain as for core-cycle: `pnpm db:seed` (+ the lifecycle scripts).
 * The seed carries a BOARD_APPROVED FY 2025-26 plan and nothing for later
 * years, so next year starts with no annual plan.
 */

/** Next fiscal year, derived the way plan-generator.tsx derives its options. */
const NEXT_FY = (() => {
  const now = new Date();
  const start = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
  const next = start + 1;
  return `${next}-${String(next + 1).slice(2)}`;
})();

function strip(page: Page) {
  return page.getByTestId(`annual-plan-${NEXT_FY}`);
}

test.describe.serial("@smoke annual plan approval", () => {
  test.describe.serial("as audit manager", () => {
    test.use({ storageState: "playwright/.auth/audit-manager.json" });

    test("generates next year's plan as a draft @smoke", async ({ page }) => {
      await page.goto("/audit-plans");
      await expect(
        page.getByRole("heading", { name: /annual plan approval/i }),
      ).toBeVisible();

      // By id: the what-if simulator below has its own "Fiscal Year" box.
      await page.locator("#fiscalYear").click();
      await page.getByRole("option", { name: `FY ${NEXT_FY}` }).click();
      await page.getByRole("button", { name: /generate preview/i }).click();
      await page.getByRole("button", { name: /commit plan/i }).click();
      await expect(page.getByText(/annual plan created!/i)).toBeVisible();

      await page.reload();
      await expect(strip(page)).toContainText(`FY ${NEXT_FY} · v1 · Draft`);
      await expect(
        strip(page).getByRole("link", { name: "Export for Board" }),
      ).toBeVisible();
    });

    test("submits it to the CAE @smoke", async ({ page }) => {
      await page.goto("/audit-plans");
      await strip(page)
        .getByRole("button", { name: "Submit for approval" })
        .click();
      await expect(strip(page)).toContainText("Submitted for approval.");
      await page.reload();
      await expect(strip(page)).toContainText(
        `FY ${NEXT_FY} · v1 · Submitted by`,
      );
      // The drafter has nothing more to do on a submitted plan.
      await expect(strip(page).getByRole("button")).toHaveCount(0);
    });

    test("cannot regenerate a submitted plan @smoke", async ({ page }) => {
      await page.goto("/audit-plans");
      // By id: the what-if simulator below has its own "Fiscal Year" box.
      await page.locator("#fiscalYear").click();
      await page.getByRole("option", { name: `FY ${NEXT_FY}` }).click();
      await page.getByRole("button", { name: /generate preview/i }).click();
      await page.getByRole("button", { name: /commit plan/i }).click();
      await expect(
        page.getByText(/is submitted for approval\. It can be regenerated/i),
      ).toBeVisible();
    });
  });

  test.describe.serial("as CAE", () => {
    test.use({ storageState: "playwright/.auth/cae.json" });

    test("approves, records the ACB resolution and revises @smoke", async ({
      page,
    }) => {
      await page.goto("/audit-plans");
      await strip(page).getByRole("button", { name: "Approve" }).click();
      await expect(strip(page)).toContainText("Approved.");
      await page.reload();
      await expect(strip(page)).toContainText(
        `FY ${NEXT_FY} · v1 · Approved by`,
      );

      await strip(page)
        .getByRole("button", { name: "Record ACB approval" })
        .click();
      await strip(page)
        .getByLabel("ACB resolution reference")
        .fill("ACB/E2E/07");
      const today = new Date().toISOString().slice(0, 10);
      await strip(page).getByLabel("Resolution date").fill(today);
      await strip(page)
        .getByRole("button", { name: "Record ACB approval" })
        .click();
      await expect(strip(page)).toContainText("ACB approval recorded.");
      await page.reload();
      await expect(strip(page)).toContainText(
        `FY ${NEXT_FY} · v1 · ACB approved on`,
      );
      await expect(strip(page)).toContainText("Resolution ACB/E2E/07");

      await strip(page).getByRole("button", { name: "Revise plan" }).click();
      await strip(page).getByRole("button", { name: "Create v2" }).click();
      await expect(strip(page)).toContainText("v2 created as a draft.");
      await page.reload();
      await expect(strip(page)).toContainText(`FY ${NEXT_FY} · v2 · Draft`);

      await strip(page)
        .getByText(/version history/i)
        .click();
      await expect(strip(page).getByText("Superseded").first()).toBeVisible();
    });
  });
});
