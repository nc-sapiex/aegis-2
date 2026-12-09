import { expect, test } from "@playwright/test";

/**
 * M11 AI & Advanced Analytics (SDD p.48), behind the `ai_analytics` flag.
 *
 * The seed chain enables no module flag, so CI runs the flag-off checks:
 * /insights redirects to the dashboard, the sidebar has no Insights entry,
 * and observation entry shows no suggestions panel.
 *
 * The flag-on checks need a tenant with `ai_analytics` in
 * tenant.settings.features (or a license that lists it); set
 * E2E_FLAG_AI_ANALYTICS=1 when running against such a database.
 */
const FLAG_ON = process.env.E2E_FLAG_AI_ANALYTICS === "1";

test.describe("AI insights", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  test.describe("flag off (default seed)", () => {
    test.skip(FLAG_ON, "tenant has ai_analytics enabled");

    test("/insights redirects to the dashboard", async ({ page }) => {
      await page.goto("/insights");
      // requireFeature redirects with ?module_disabled=true; Next.js may drop
      // the query on the RSC soft-redirect, so assert the path only.
      await expect(page).toHaveURL(/\/dashboard(\?|$)/);
      await expect(page).not.toHaveURL(/\/insights\b/);
    });

    test("the sidebar has no Insights entry", async ({ page }) => {
      await page.goto("/dashboard");
      const sidebar = page.locator('[data-sidebar="sidebar"]');
      await expect(
        sidebar.getByRole("link", { name: "Findings", exact: true }),
      ).toBeVisible();
      await expect(
        sidebar.getByRole("link", { name: "Insights", exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("flag on", () => {
    test.skip(!FLAG_ON, "set E2E_FLAG_AI_ANALYTICS=1 with the flag enabled");

    test("the Insights page shows its three registers", async ({ page }) => {
      await page.goto("/dashboard");
      await page
        .locator('[data-sidebar="sidebar"]')
        .getByRole("link", { name: "Insights", exact: true })
        .click();
      await expect(page).toHaveURL(/\/insights$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Insights" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Predicted branch risk" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Anomalies" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Recurring themes" }),
      ).toBeVisible();
    });
  });
});

test.describe("Observation entry suggestions", () => {
  // LEAD_AUDITOR holds both observation:create and ai_insights:read.
  test.use({ storageState: "playwright/.auth/lead-auditor.json" });

  test("panel visibility follows the flag", async ({ page }) => {
    await page.goto("/findings/new");
    const panel = page.getByRole("complementary", {
      name: "Smart suggestions",
    });
    if (!FLAG_ON) {
      await expect(page.getByLabel("Title *")).toBeVisible();
      await expect(panel).toHaveCount(0);
      return;
    }
    await expect(panel).toBeVisible();
    await page.getByLabel("Title *").fill("Cash retention limit exceeded");
    await page
      .getByLabel("Description *")
      .fill("Cash held above the sanctioned retention limit on several days");
    await expect(panel.getByText("Similar past observations")).toBeVisible({
      timeout: 10_000,
    });
  });
});
