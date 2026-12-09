import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * M18 IS / EDP audit pages. The CAE holds is_audit:read; the module is behind
 * the is_audit flag, so a tenant without it is redirected to the dashboard —
 * the spec asserts that redirect instead of failing when the flag is off.
 */
test.describe("IS audit module", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  const pages = [
    { path: "/is-audit", heading: "IS / EDP audit" },
    { path: "/is-audit/checklists", heading: "IS audit checklists" },
    { path: "/is-audit/vendors", heading: "Vendor risk" },
    { path: "/is-audit/dr-drills", heading: "DR drills" },
    { path: "/is-audit/gap-analysis", heading: "IS gap analysis" },
  ];

  for (const { path, heading } of pages) {
    test(`${path} renders read-only for the CAE, or redirects when the flag is off`, async ({
      page,
    }) => {
      await page.goto(path);
      if (page.url().includes("module_disabled=true")) {
        await expect(page.getByRole("link", { name: "IS Audit" })).toHaveCount(
          0,
        );
        return;
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(
        page.getByRole("navigation", { name: "IS audit sections" }),
      ).toBeVisible();
      // CAE reads only: no write controls.
      await expect(
        page.getByRole("button", {
          name: /Add application|Assess vendor|Plan drill|Start checklist/,
        }),
      ).toHaveCount(0);

      const results = await new AxeBuilder({ page }).analyze();
      const critical = results.violations.filter(
        (v) => v.impact === "critical",
      );
      expect(critical).toEqual([]);
    });
  }
});
