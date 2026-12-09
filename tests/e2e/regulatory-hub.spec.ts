import { test, expect } from "@playwright/test";

/**
 * Regulatory Observation & Follow-up Hub (SDD M19).
 *
 * Preconditions (CI seeds these; locally run `pnpm test:e2e:setup`):
 *  - the CAE test user's tenant has "regulatory_hub" in settings.features
 *    (or a license carrying it). With the flag off, /regulatory redirects to
 *    the dashboard and the first test below is skipped with a reason.
 *
 * Written, not run, in the module-wave session; CI runs it.
 */

const REFERENCE = `RBI/E2E/${Date.now()}`;

test.describe("Regulatory hub", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  test("CAE records an inspection report's paras and opens one", async ({
    page,
  }) => {
    await page.goto("/regulatory");
    test.skip(
      /\/dashboard/.test(page.url()),
      "regulatory_hub flag is not enabled for the CAE test tenant",
    );

    await expect(
      page.getByRole("heading", { level: 1, name: "Regulatory observations" }),
    ).toBeVisible();
    await expect(page.getByText("Ageing of open paras")).toBeVisible();

    await page.getByRole("link", { name: "Record paras" }).click();
    await expect(page).toHaveURL(/\/regulatory\/new$/);

    await page.getByLabel(/Inspection reference/).fill(REFERENCE);
    await page
      .getByLabel("Paras: one per line", { exact: false })
      .fill(
        [
          "2.1\tCredit\tMajor\tValuation reports not obtained before sanction.",
          "2.2\tKYC/AML\tMinor\tPeriodic KYC update pending for 312 accounts.",
        ].join("\n"),
      );
    await expect(page.getByText("2 paras read")).toBeVisible();
    await page.getByRole("button", { name: "Add 2 paras" }).click();

    await expect(page).toHaveURL(/\/regulatory\?reference=/);
    const link = page.getByRole("link", { name: `${REFERENCE} · 2.1` });
    await expect(link).toBeVisible();
    await link.click();

    await expect(
      page.getByRole("heading", { level: 1, name: `${REFERENCE} · para 2.1` }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Action taken report" }),
    ).toBeVisible();
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  });

  test("ATR export responds with a spreadsheet", async ({ request }) => {
    const res = await request.get("/api/exports/regulatory-atr?format=xlsx");
    test.skip(res.status() === 404, "regulatory_hub flag is not enabled");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("spreadsheetml");
  });
});

test.describe("Regulatory hub access", () => {
  test.use({ storageState: "playwright/.auth/auditor.json" });

  test("an auditor without regulatory:read is sent to the dashboard", async ({
    page,
  }) => {
    await page.goto("/regulatory");
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  });
});
