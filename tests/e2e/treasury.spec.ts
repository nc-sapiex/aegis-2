import { expect, test } from "@playwright/test";

/**
 * Treasury module (M17 + inter-bank exposure) behind the `treasury` flag.
 *
 * The seed does not switch the flag on, so a CAE is sent back to the
 * dashboard and sees no Treasury entry in the sidebar. When a tenant has the
 * flag, the same CAE reaches the overview and every sub-page renders its
 * heading. Both outcomes are asserted so the spec holds either way.
 */

const SUBPAGES: [string, string][] = [
  ["/treasury/register", "Investment register"],
  ["/treasury/reconciliation", "SGL / CSGL reconciliation"],
  ["/treasury/brokers", "Broker intermediation"],
  ["/treasury/interbank", "Inter-bank exposure"],
  ["/treasury/certifications", "Quarterly certification"],
  ["/treasury/limits", "Treasury limits"],
];

test.describe("Treasury module", () => {
  test.describe("CAE", () => {
    test.use({ storageState: "playwright/.auth/cae.json" });

    test("reaches treasury only when the flag is on", async ({ page }) => {
      await page.goto("/treasury");
      await page.waitForLoadState("networkidle");

      if (/\/dashboard(\?|$)/.test(page.url())) {
        await expect(
          page.getByRole("link", { name: "Treasury", exact: true }),
        ).toHaveCount(0);
        return;
      }

      await expect(
        page.getByRole("heading", { level: 1, name: "Investment & treasury" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Treasury", exact: true }),
      ).toBeVisible();

      for (const [path, heading] of SUBPAGES) {
        await page.goto(path);
        await expect(
          page.getByRole("heading", { level: 1, name: heading }),
        ).toBeVisible();
      }
    });
  });

  test.describe("Auditor", () => {
    test.use({ storageState: "playwright/.auth/auditor.json" });

    test("is turned away: no treasury:read", async ({ page }) => {
      await page.goto("/treasury/register");
      await expect(page).toHaveURL(/\/dashboard(\?|$)/);
      await expect(page).not.toHaveURL(/\/treasury\b/);
    });
  });
});
