import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { Client } from "pg";
import { withTenantAuditContext } from "./audit-context";

/**
 * M8 risk register + M14 audit universe, end to end as the CAE.
 *
 * The module sits behind the `risk_register` flag. beforeAll turns it on in
 * tenant.settings.features for every tenant (raw `pg`, as in core-cycle:
 * the generated Prisma client does not load in Playwright's transform) and
 * afterAll removes only the key it added, so other specs see the flag off.
 *
 * The role projects replay this spec, so every name carries a run suffix.
 */

const SUFFIX = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ENTITY = `Treasury Department E2E ${SUFFIX}`;
const STATEMENT = `Investment limits breached without board approval ${SUFFIX}`;

async function withOwnerDb<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const connectionString = process.env.DATABASE_OWNER_URL;
  if (!connectionString) {
    throw new Error("DATABASE_OWNER_URL is not set — cannot toggle the flag");
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Add (on) or remove (off) the risk_register key in every tenant's
 * settings.features that lacks / has it. Tenant carries the audit trigger, so
 * each tenant's update runs in its own transaction with that tenant's
 * context. Returns whether any tenant changed.
 */
async function setRiskRegisterFlag(c: Client, on: boolean): Promise<boolean> {
  const { rows } = await c.query<{ id: string }>(
    on
      ? `SELECT id FROM "Tenant"
          WHERE NOT COALESCE(settings->'features', '[]'::jsonb) ? 'risk_register'`
      : `SELECT id FROM "Tenant"
          WHERE COALESCE(settings->'features', '[]'::jsonb) ? 'risk_register'`,
  );
  for (const { id } of rows) {
    await withTenantAuditContext(c, id, "e2e.risk_register_flag", () =>
      c.query(
        on
          ? `UPDATE "Tenant"
                SET settings = jsonb_set(
                      COALESCE(settings, '{}'::jsonb),
                      '{features}',
                      COALESCE(settings->'features', '[]'::jsonb) || '["risk_register"]'::jsonb)
              WHERE id = $1::uuid`
          : `UPDATE "Tenant"
                SET settings = jsonb_set(settings, '{features}',
                      (settings->'features') - 'risk_register')
              WHERE id = $1::uuid`,
        [id],
      ),
    );
  }
  return rows.length > 0;
}

let addedFlag = false;

test.describe.serial("risk register module", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  test.beforeAll(async () => {
    addedFlag = await withOwnerDb((c) => setRiskRegisterFlag(c, true));
  });

  test.afterAll(async () => {
    if (!addedFlag) return;
    await withOwnerDb((c) => setRiskRegisterFlag(c, false));
  });

  test("adds an auditable entity and lists it as never audited", async ({
    page,
  }) => {
    await page.goto("/audit-universe");
    await expect(
      page.getByRole("heading", { level: 1, name: "Audit universe" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Add entity" }).click();
    const panel = page.getByRole("dialog", { name: "Add auditable entity" });
    await panel.getByLabel("Entity type").selectOption("HO_DEPARTMENT");
    await panel.getByLabel("Name").fill(ENTITY);
    await panel.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name: ENTITY })).toBeVisible();

    await page
      .getByRole("link", { name: "Overdue vs RBI periodicity" })
      .click();
    const row = page.getByRole("row", { name: new RegExp(ENTITY) });
    await expect(row).toBeVisible();
    await expect(row.getByText("Never audited")).toBeVisible();
  });

  test("records a risk and a breached KRI", async ({ page }) => {
    await page.goto("/risk-register");
    await page.getByRole("button", { name: "Add risk" }).click();
    const panel = page.getByRole("dialog", { name: "Add risk" });
    await panel.getByLabel("Auditable entity").selectOption({ label: ENTITY });
    await panel.getByLabel("Risk statement").fill(STATEMENT);
    await panel.getByLabel("Category").selectOption("MARKET");
    await panel.getByLabel("Likelihood (1–5)").fill("4");
    await panel.getByLabel("Impact (1–5)").fill("4");
    await panel.getByLabel("Control effectiveness").selectOption("WEAK");
    await panel.getByRole("button", { name: "Save" }).click();

    const link = page.getByRole("link", { name: STATEMENT });
    await expect(link).toBeVisible();
    await link.click();
    await expect(
      page.getByRole("heading", { level: 1, name: ENTITY }),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: "3.40" })).toBeVisible();

    await page.getByRole("button", { name: "Add KRI" }).click();
    const kri = page.getByRole("dialog", { name: "Add KRI" });
    await kri.getByLabel("Indicator name").fill("Non-SLR investment %");
    await kri.getByLabel("Lower threshold").fill("8");
    await kri.getByLabel("Upper threshold").fill("10");
    await kri.getByLabel("Current value (optional)").fill("10.5");
    await kri.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Breached", { exact: true })).toBeVisible();
  });

  test("what-if shows the plan impact without saving", async ({ page }) => {
    await page.goto("/risk-register/simulate");
    await expect(
      page.getByRole("heading", { level: 1, name: "What-if simulation" }),
    ).toBeVisible();
    await page.getByLabel(`Worsen ${ENTITY} by percent`).fill("50");
    await expect(
      page.getByRole("row", { name: new RegExp(ENTITY) }).first(),
    ).toContainText("5.00");
  });

  test("risk register page has no critical axe violations", async ({
    page,
  }) => {
    await page.goto("/risk-register");
    await page.waitForSelector("h1");
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "critical")).toEqual(
      [],
    );
  });
});
