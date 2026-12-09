import { test, expect } from "@playwright/test";
import { Client } from "pg";

/**
 * M16 IRAC & Provisioning Engine through the real UI: switch the module on
 * for the CAE's tenant, import a CBS loan CSV, run the recomputation, read
 * the branch-wise deviations and exceptions, download the XLSX.
 *
 * Runs once, in the `cae` project only (the other role projects skip it):
 * it writes imports and runs. The irac flag is set and restored straight in
 * Postgres as the owner (DATABASE_OWNER_URL, CI's e2e job env), because the
 * flag has no UI yet. Raw `pg`, not Prisma — see core-cycle.spec.ts.
 *
 * Written, not run locally (CLAUDE.md: E2E runs in CI).
 */

const CAE_EMAIL = "priya.sharma@apexbank.example";
const AS_ON = "2026-03-31";

async function withOwner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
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

async function setIracFlag(on: boolean): Promise<string> {
  return withOwner(async (c) => {
    const { rows } = await c.query<{
      tenantId: string;
      code: string;
      settings: { features?: unknown } | null;
    }>(
      `SELECT u."tenantId", b.code, t.settings
         FROM "User" u
         JOIN "Tenant" t ON t.id = u."tenantId"
         JOIN "Branch" b ON b."tenantId" = u."tenantId"
        WHERE u.email = $1 ORDER BY b.code LIMIT 1`,
      [CAE_EMAIL],
    );
    if (rows.length === 0) throw new Error("No branch for the CAE's tenant");
    const { tenantId, code, settings } = rows[0];
    const current = Array.isArray(settings?.features)
      ? (settings.features as unknown[]).filter(
          (f): f is string => typeof f === "string" && f !== "irac",
        )
      : [];
    const features = on ? [...current, "irac"] : current;

    // Tenant carries the audit trigger, which reads the session GUCs; set
    // them as a system actor inside one transaction (fixture setup).
    await c.query("BEGIN");
    await c.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [
      tenantId,
    ]);
    await c.query(
      `SELECT set_config('app.current_action', 'e2e.irac_flag_set', true)`,
    );
    await c.query(
      `UPDATE "Tenant"
          SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb),
                                   '{features}', $2::jsonb)
        WHERE id = $1::uuid`,
      [tenantId, JSON.stringify(features)],
    );
    await c.query("COMMIT");
    return code;
  });
}

test.describe.serial("IRAC & provisioning", () => {
  let branchCode: string;

  // Playwright requires a destructured fixtures argument even when unused.
  test.beforeAll(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "cae", "Runs once, as the CAE");
    branchCode = await setIracFlag(true);
  });

  test.afterAll(async ({}, testInfo) => {
    if (testInfo.project.name === "cae") await setIracFlag(false);
  });

  test.use({ storageState: "playwright/.auth/cae.json" });

  test("CAE imports CBS loan data, runs IRAC and exports deviations", async ({
    page,
  }) => {
    await page.goto("/irac");
    await expect(
      page.getByRole("heading", { level: 1, name: /irac & provisioning/i }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "IRAC" })).toBeVisible();

    const csv = [
      "Branch Code,Account No,Product,Sanction Limit,Outstanding,DPD,Security Value,Asset Classification,Provision Held",
      `${branchCode},E2E-IRAC-1,TL,100000,100000,0,0,Standard,400`,
      `${branchCode},E2E-IRAC-2,TL,100000,100000,120,0,Standard,400`,
    ].join("\n");

    const form = page.getByRole("form", { name: /import cbs loan data/i });
    await form.getByLabel(/as-on date/i).fill(AS_ON);
    await form.getByLabel(/cbs loan export/i).setInputFiles({
      name: "e2e-cbs-loans.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await form.getByRole("button", { name: "Import" }).click();
    await expect(form.getByText(/2 accounts imported/i)).toBeVisible();

    const importRow = page
      .getByRole("row")
      .filter({ hasText: "e2e-cbs-loans.csv" })
      .first();
    await importRow.getByRole("button", { name: "Run" }).click();

    await expect(page).toHaveURL(/\/irac\/runs\/[0-9a-f-]{36}/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /irac run as on 31 mar 2026/i,
      }),
    ).toBeVisible();
    const exceptions = page.locator("section", {
      has: page.getByRole("heading", { name: /^exceptions/i }),
    });
    await expect(exceptions.getByText("E2E-IRAC-2").first()).toBeVisible();
    await expect(
      exceptions.getByText("Delayed NPA recognition").first(),
    ).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /export deviations/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`irac-deviations-${AS_ON}.xlsx`);
  });
});
