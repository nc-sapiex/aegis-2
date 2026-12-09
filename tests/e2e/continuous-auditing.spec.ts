import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { Client } from "pg";

/**
 * Continuous auditing (SDD M10) through the real UI: install the NPA rule
 * pack, upload a loans CSV and read its quality report, run the rules, triage
 * an exception, and check the monitoring dashboard.
 *
 * The module is behind the `continuous_auditing` flag, which seed data leaves
 * off. beforeAll turns it on in the CAE's tenant settings (raw `pg`, as
 * core-cycle.spec.ts does) and afterAll restores the previous settings. When
 * a license file is configured its feature list wins over tenant settings
 * (src/lib/feature-flags.ts), so the license must carry the flag too.
 *
 * Runs in the `cae` project only: the role projects replay every spec, and
 * this one writes data.
 */
const CAE_EMAIL = "priya.sharma@apexbank.example";
const FLAG = "continuous_auditing";

let previousSettings: unknown = null;
let tenantId: string | null = null;

/**
 * Tenant is an audited table: an UPDATE without the session context the
 * audit trigger reads fails on AuditLog.tenantId. Set it the way
 * setSessionContext does for a system actor, inside one transaction.
 */
async function updateTenantSettings(
  c: Client,
  id: string,
  sql: string,
  params: unknown[],
): Promise<void> {
  await c.query("BEGIN");
  try {
    await c.query(
      "SELECT set_config('app.current_action', 'e2e.module_flag_set', TRUE)",
    );
    await c.query("SELECT set_config('app.current_justification', '', TRUE)");
    await c.query("SELECT set_config('app.current_tenant_id', $1, TRUE)", [id]);
    await c.query(sql, params);
    await c.query("COMMIT");
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  }
}

async function withDb<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const connectionString = process.env.DATABASE_OWNER_URL;
  if (!connectionString) throw new Error("DATABASE_OWNER_URL is not set");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test.describe.serial("continuous auditing", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== "cae") return;
    await withDb(async (c) => {
      const res = await c.query<{ id: string; settings: unknown }>(
        `SELECT t.id, t.settings FROM "Tenant" t JOIN "User" u ON u."tenantId" = t.id WHERE u.email = $1`,
        [CAE_EMAIL],
      );
      tenantId = res.rows[0]?.id ?? null;
      previousSettings = res.rows[0]?.settings ?? null;
      if (!tenantId) throw new Error(`No tenant for ${CAE_EMAIL}`);
      await updateTenantSettings(
        c,
        tenantId,
        `UPDATE "Tenant"
            SET settings = jsonb_set(
              COALESCE(settings, '{}'::jsonb),
              '{features}',
              COALESCE(settings->'features', '[]'::jsonb) || to_jsonb($2::text)
            )
          WHERE id = $1::uuid`,
        [tenantId, FLAG],
      );
    });
  });

  test.afterAll(async ({}, testInfo) => {
    if (testInfo.project.name !== "cae" || !tenantId) return;
    const id = tenantId;
    await withDb((c) =>
      updateTenantSettings(
        c,
        id,
        `UPDATE "Tenant" SET settings = $2::jsonb WHERE id = $1::uuid`,
        [
          id,
          previousSettings === null ? null : JSON.stringify(previousSettings),
        ],
      ),
    );
  });

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "cae", "Writes data: cae project only");
  });

  const suffix = Date.now().toString(36).toUpperCase();
  const overdue = `E2E-${suffix}-1`;

  test("install the NPA pack", async ({ page }) => {
    await page.goto("/continuous-auditing/rules");
    await expect(
      page.getByRole("heading", { name: "Rule packs" }),
    ).toBeVisible();
    const row = page.getByRole("row", { name: /NPA early warning/ });
    await row.getByRole("button", { name: /Install|Update/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /installed/i }),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: "NP-02" })).toBeVisible();
  });

  test("upload a loans file and read its quality report", async ({ page }) => {
    await page.goto("/continuous-auditing/data");
    await page.getByLabel("Data domain").selectOption("LOANS");
    await page.getByLabel("Data as of").fill("2026-12-01");
    const csv = [
      "Account No,Branch Code,Borrower Name,Sanction Date,Sanction Amount,Outstanding,DPD,Asset Class",
      `${overdue},B001,Asha Traders,01/04/2024,500000,420000,95,SMA2`,
      `E2E-${suffix}-2,B001,Ravi Stores,01/04/2024,300000,250000,10,STANDARD`,
      `E2E-${suffix}-2,B001,Ravi Stores,01/04/2024,300000,250000,10,STANDARD`,
      `E2E-${suffix}-3,B001,,01/04/2024,100000,90000,0,STANDARD`,
    ].join("\n");
    await page.getByLabel(/CSV file/).setInputFiles({
      name: "loans.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await page.getByRole("button", { name: "Upload and validate" }).click();
    await expect(
      page.getByText(
        "2 of 4 rows accepted · 1 missing · 0 invalid · 1 duplicate",
      ),
    ).toBeVisible();
    await page.getByRole("link", { name: "Open the quality report" }).click();
    await expect(
      page.getByRole("heading", { name: "Data quality report" }),
    ).toBeVisible();
    await expect(page.getByText("Duplicate keys")).toBeVisible();
  });

  test("run the rules and triage the exception", async ({ page }) => {
    await page.goto("/continuous-auditing/rules");
    await page.getByRole("button", { name: "Run rules now" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /new exceptions/ }),
    ).toBeVisible();

    await page.goto("/continuous-auditing/exceptions?status=OPEN");
    const row = page.getByRole("row", { name: new RegExp(overdue) });
    await expect(row).toBeVisible();
    await row.getByRole("checkbox").check();
    await page.getByLabel("Move to").selectOption("UNDER_REVIEW");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Updated 1." }),
    ).toBeVisible();

    await page.goto("/continuous-auditing/exceptions?status=UNDER_REVIEW");
    await expect(
      page.getByRole("row", { name: new RegExp(overdue) }),
    ).toBeVisible();
  });

  test("monitoring dashboard shows coverage and has no critical axe violations", async ({
    page,
  }) => {
    await page.goto("/continuous-auditing");
    await expect(page.getByText("Population coverage")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Exception to audit pipeline" }),
    ).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "critical")).toEqual(
      [],
    );
  });
});
