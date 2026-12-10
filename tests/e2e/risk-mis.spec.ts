import { expect, test } from "@playwright/test";
import { Client } from "pg";

/**
 * Risk MIS (SDD p65, p69, p70) behind the risk_mis module flag.
 *
 * The seed leaves every module flag off, so this spec turns risk_mis on for
 * the CAE's tenant through DATABASE_OWNER_URL (raw pg, as core-cycle.spec.ts
 * does; the generated Prisma client does not load under Playwright) and
 * turns it off again afterwards. Tenant is an audited table, so the update
 * runs in a transaction that sets the same session context
 * withAuditedMutation sets for a system actor.
 *
 * Runs once, under the cae project only: it writes housekeeping readings and
 * quarterly figures, and replaying it under five role projects would only
 * repeat the same upserts.
 */

const CAE_EMAIL = "priya.sharma@apexbank.example";

async function setRiskMisFlag(on: boolean): Promise<void> {
  const connectionString = process.env.DATABASE_OWNER_URL;
  if (!connectionString) throw new Error("DATABASE_OWNER_URL is not set");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const { rows } = await client.query<{ tenantId: string }>(
      `SELECT "tenantId" FROM "User" WHERE email = $1`,
      [CAE_EMAIL],
    );
    const tenantId = rows[0]?.tenantId;
    if (!tenantId) throw new Error(`No user ${CAE_EMAIL} in the seed`);
    await client.query("BEGIN");
    await client.query(
      `SELECT set_config('app.current_action', 'e2e.module_flag_set', TRUE),
              set_config('app.current_justification', '', TRUE),
              set_config('app.current_tenant_id', $1, TRUE)`,
      [tenantId],
    );
    await client.query(
      `UPDATE "Tenant"
          SET settings = jsonb_set(
                COALESCE(settings, '{}'::jsonb),
                '{features}',
                CASE WHEN $2::boolean
                  THEN (SELECT COALESCE(jsonb_agg(DISTINCT f), '[]'::jsonb)
                          FROM jsonb_array_elements_text(
                                 COALESCE(settings->'features', '[]'::jsonb) || '["risk_mis"]'::jsonb) f)
                  ELSE COALESCE((SELECT jsonb_agg(f)
                                   FROM jsonb_array_elements_text(
                                          COALESCE(settings->'features', '[]'::jsonb)) f
                                  WHERE f <> 'risk_mis'), '[]'::jsonb)
                END)
        WHERE id = $1::uuid`,
      [tenantId, on],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

test.describe.serial("Risk MIS", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  test.beforeAll(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "cae", "runs once, as the CAE");
    test.skip(!process.env.DATABASE_OWNER_URL, "needs DATABASE_OWNER_URL");
    await setRiskMisFlag(true);
  });

  test.afterAll(async ({}, testInfo) => {
    if (testInfo.project.name !== "cae" || !process.env.DATABASE_OWNER_URL)
      return;
    await setRiskMisFlag(false);
  });

  test("the sidebar shows Risk MIS and the overview opens", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "Risk MIS" }).first().click();
    await expect(page).toHaveURL(/\/risk-mis$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Risk MIS" }),
    ).toBeVisible();
  });

  test("a housekeeping reading past the red age line shows red and escalated", async ({
    page,
  }) => {
    await page.goto("/risk-mis/housekeeping?period=2026-11");
    await expect(
      page.getByRole("heading", { level: 1, name: "Housekeeping health" }),
    ).toBeVisible();

    await page
      .getByLabel("Inter-branch unreconciled entries, Entries")
      .fill("60");
    await page
      .getByLabel("Inter-branch unreconciled entries, Oldest entry (days)")
      .fill("120");
    await page.getByRole("button", { name: "Save readings" }).click();
    await expect(page.getByRole("status").first()).toContainText(/Saved 1/);

    const register = page.locator("table").first();
    await expect(register).toContainText("Red");
    await expect(register).toContainText("Escalated");
  });

  test("a CRAR below the tier minimum is a red breach on the capital dashboard", async ({
    page,
  }) => {
    await page.goto("/risk-mis/dashboards/inputs?quarter=2026-Q3");
    await page.getByLabel("CRAR", { exact: true }).fill("8.5");
    await page.getByRole("button", { name: /Save figures for/ }).click();
    await expect(page.getByRole("status")).toContainText(/Saved/);

    await page.goto("/risk-mis/dashboards?quarter=2026-Q3");
    const capital = page.locator("section#CAPITAL");
    const crarRow = capital.getByRole("row", { name: /^CRAR/ });
    await expect(crarRow).toContainText("8.50%");
    await expect(crarRow).toContainText("Red");
  });

  test("the inspection pack lists nine components and downloads as one zip", async ({
    page,
  }) => {
    await page.goto("/risk-mis/inspection-pack");
    const rows = page.locator("table tbody tr");
    await expect(rows).toHaveCount(9);
    await expect(
      page.getByText("Data source not enabled").first(),
    ).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("download-inspection-pack").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(
      /^rbi-inspection-pack-fy\d{4}-\d{2}-\d{4}-\d{2}-\d{2}\.zip$/,
    );
  });
});
