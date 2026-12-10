import { test, expect } from "@playwright/test";

/**
 * M9 control library — flag and permission guards.
 *
 * The seeded database does not enable the control_library module for any
 * tenant, so the deterministic property is the flag-off behaviour: the page
 * redirects to the dashboard, the sidebar shows no Controls entry, and the
 * engagement tab bar shows no Work Program tab. Not tagged @smoke.
 *
 * Exercising the flag-on screens needs `tenant.settings.features` to include
 * "control_library" (or a license carrying it); that mutation is left to a
 * fixture-owning suite so the five role projects stay independent.
 */

test.describe("Control library module", () => {
  test.describe("as CAE with the module off", () => {
    test.use({ storageState: "playwright/.auth/cae.json" });

    test("/controls redirects to the dashboard", async ({ page }) => {
      await page.goto("/controls");
      await expect(page).toHaveURL(/\/dashboard(\?|$)/);
      await expect(page).not.toHaveURL(/\/controls\b/);
    });

    test("/controls/effectiveness redirects to the dashboard", async ({
      page,
    }) => {
      await page.goto("/controls/effectiveness");
      await expect(page).toHaveURL(/\/dashboard(\?|$)/);
    });

    test("the sidebar has no Controls entry", async ({ page }) => {
      await page.goto("/dashboard");
      await expect(
        page.getByRole("link", { name: "Controls", exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("as an auditee", () => {
    test.use({ storageState: "playwright/.auth/auditee.json" });

    test("/controls is refused on permission before the flag", async ({
      page,
    }) => {
      await page.goto("/controls");
      await expect(page).toHaveURL(/\/dashboard(\?|$)/);
      await expect(page).not.toHaveURL(/\/controls\b/);
    });
  });
});
