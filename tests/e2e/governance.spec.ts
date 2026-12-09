import { test, expect, type Page } from "@playwright/test";

/**
 * M20 Governance & Board Compliance (SDD pp. 67–68).
 *
 * The module sits behind the `governance` feature flag. The seeded tenant
 * may run with the flag off (the default) or on (tenant.settings.features
 * contains "governance"); each test asserts the behaviour for whichever
 * state the environment is in, and the flag-on path walks every page.
 *
 * Written for CI; not run locally (see tests/CLAUDE.md).
 */

async function governanceEnabled(page: Page): Promise<boolean> {
  await page.goto("/governance");
  await page.waitForLoadState("networkidle");
  return /\/governance(\?|$)/.test(page.url());
}

test.describe("Governance module", () => {
  test.describe("as an auditor", () => {
    test.use({ storageState: "playwright/.auth/auditor.json" });

    test("cannot open the governance pages", async ({ page }) => {
      for (const path of [
        "/governance",
        "/governance/committees",
        "/governance/policies",
        "/governance/agenda",
      ]) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/dashboard(\?|$)/);
      }
      await expect(
        page.getByRole("link", { name: "Governance", exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("as the head of internal audit", () => {
    test.use({ storageState: "playwright/.auth/cae.json" });

    test("follows the governance flag", async ({ page }) => {
      const enabled = await governanceEnabled(page);
      const navLink = page.getByRole("link", {
        name: "Governance",
        exact: true,
      });

      if (!enabled) {
        await expect(page).toHaveURL(/\/dashboard/);
        await expect(navLink).toHaveCount(0);
        return;
      }

      await expect(navLink).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: "ACB workspace" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Serious irregularities/ }),
      ).toBeVisible();

      const sub = page.getByRole("navigation", { name: "Governance" });

      await sub.getByRole("link", { name: "Committees" }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Committees" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add committee" }),
      ).toBeVisible();

      await sub.getByRole("link", { name: "Agenda builder" }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "ACB agenda builder" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Download PDF" }),
      ).toHaveAttribute("href", "/api/governance/agenda-pack?format=pdf");
      // Extension points are visible, not silently missing.
      await expect(
        page.getByRole("heading", { name: /IRAC deviation summary/ }),
      ).toBeVisible();

      const pdf = await page.request.get(
        "/api/governance/agenda-pack?format=pdf",
      );
      expect(pdf.status()).toBe(200);
      expect(pdf.headers()["content-type"]).toContain("application/pdf");

      await sub.getByRole("link", { name: "Board review calendar" }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Board review calendar" }),
      ).toBeVisible();

      await sub.getByRole("link", { name: "Policy library" }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Policy library" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add policy" }),
      ).toBeVisible();
    });
  });
});
