import { test, expect } from "@playwright/test";

/**
 * M13 Quality management behind its feature flag.
 *
 * The seeded E2E tenant does not carry the "quality" flag, and Tenant is an
 * audited table, so this spec does not flip the flag with raw SQL (an
 * un-contexted write to an audited table aborts at the trigger). It asserts
 * the gate instead: with the flag off, neither a permitted role nor an
 * unpermitted one reaches /quality, and the sidebar shows no Quality entry.
 * Read-only, so replaying it under every role project is harmless.
 *
 * Set E2E_QUALITY_ENABLED=1 against a database whose tenant has
 * settings.features including "quality" to run the flag-on checks too.
 */

test.describe("Quality management, flag off", () => {
  test.skip(
    !!process.env.E2E_QUALITY_ENABLED,
    "The tenant has the quality flag on (E2E_QUALITY_ENABLED=1)",
  );
  test.use({ storageState: "playwright/.auth/cae.json" });

  test("CAE is redirected off /quality and sees no Quality nav entry", async ({
    page,
  }) => {
    await page.goto("/quality");
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);
    await expect(
      page.getByRole("link", { name: "Quality", exact: true }),
    ).toHaveCount(0);
  });

  test("the QA pack export answers 404 rather than a file", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/exports/quality/00000000-0000-4000-8000-000000000000",
    );
    expect([403, 404]).toContain(res.status());
  });
});

test.describe("Quality management, permission guard", () => {
  test.use({ storageState: "playwright/.auth/auditee.json" });

  test("an auditee cannot reach /quality", async ({ page }) => {
    await page.goto("/quality");
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  });
});

test.describe("Quality management, flag on", () => {
  test.skip(
    !process.env.E2E_QUALITY_ENABLED,
    "Needs a tenant with the quality flag (E2E_QUALITY_ENABLED=1)",
  );
  test.use({ storageState: "playwright/.auth/cae.json" });

  test("CAE sees the audit function health register and cycles", async ({
    page,
  }) => {
    await page.goto("/quality");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Quality of internal audit",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Audit function health/ }),
    ).toBeVisible();
    await expect(page.getByText("Plan completion")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Assessment cycles" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Quality", exact: true }),
    ).toBeVisible();
  });
});
