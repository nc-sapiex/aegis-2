import { test, expect } from "@playwright/test";
import { Client } from "pg";
import { tenantIdOf, withTenantAuditContext } from "./audit-context";

/**
 * Concurrent audit (SDD M15) end to end: the CAE turns the module on,
 * loads the RBI-aligned scope templates and assigns a concurrent auditor
 * to a branch; the auditor marks a checkpoint satisfactory from the
 * keyboard and escalates a serious irregularity; the CAE sees it in the
 * escalation register.
 *
 * Fixture set-up runs through DATABASE_OWNER_URL, because the seed carries
 * no Concurrent Auditor and leaves the module flag off:
 *   - tenant A's settings.features gains "concurrent_audit" (idempotent);
 *   - suresh.patil (the seeded AUDITOR) gains CONCURRENT_AUDITOR for the
 *     run and loses it in afterAll. Roles are re-read on every request
 *     (src/data-access/session.ts), so the existing storageState works.
 *
 * The role projects in playwright.config.ts replay every spec once each;
 * this one mutates data, so it runs only in the `cae` project.
 */

const CAE = "playwright/.auth/cae.json";
const AUDITOR = "playwright/.auth/auditor.json";
const AUDITOR_EMAIL = "suresh.patil@apexbank.example";
const BRANCH_LABEL = /BR012 · Wanowrie Branch/;

async function db<T>(fn: (c: Client) => Promise<T>): Promise<T> {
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

// A retry would replay the whole serial block against data the first
// attempt already changed (a locked CSH-02); fail once, legibly.
test.describe.configure({ mode: "serial", retries: 0 });

test.describe("Concurrent audit", () => {
  test.beforeEach(() => {
    test.skip(
      test.info().project.name !== "cae",
      "mutates data; runs once, in the cae project",
    );
  });

  test.beforeAll(async () => {
    if (test.info().project.name !== "cae") return;
    await db(async (c) => {
      // Start clean: drop this auditor's assignments from an earlier run.
      // ConcurrentAuditEscalation is append-only (its DELETE rule in
      // prisma/sql/095_append_only_tables.sql is a no-op), and escalations
      // restrict deletion of their entry, so they go by TRUNCATE, the way
      // prisma/seed.ts and the integration harness clear append-only tables.
      // This runs against the disposable e2e database only.
      await c.query(`TRUNCATE "ConcurrentAuditEscalation"`);
      const tenantId = await tenantIdOf(c, AUDITOR_EMAIL);
      await withTenantAuditContext(
        c,
        tenantId,
        "e2e.concurrent_audit_setup",
        async () => {
          await c.query(
            `UPDATE "Tenant" t
              SET settings = jsonb_set(
                    COALESCE(t.settings::jsonb, '{}'::jsonb),
                    '{features}',
                    (SELECT to_jsonb(ARRAY(SELECT DISTINCT f FROM unnest(
                       ARRAY(SELECT jsonb_array_elements_text(
                         COALESCE(t.settings::jsonb->'features', '[]'::jsonb)))
                       || ARRAY['concurrent_audit']) AS f))))
            WHERE t.id = (SELECT "tenantId" FROM "User" WHERE email = $1)`,
            [AUDITOR_EMAIL],
          );
          await c.query(
            `DELETE FROM "ConcurrentAuditAssignment" WHERE "auditorId" =
             (SELECT id FROM "User" WHERE email = $1)`,
            [AUDITOR_EMAIL],
          );
          await c.query(
            `UPDATE "User"
              SET roles = array_append(roles, 'CONCURRENT_AUDITOR')
            WHERE email = $1 AND NOT ('CONCURRENT_AUDITOR' = ANY(roles))`,
            [AUDITOR_EMAIL],
          );
        },
      );
    });
  });

  test.afterAll(async () => {
    if (test.info().project.name !== "cae") return;
    await db(async (c) =>
      withTenantAuditContext(
        c,
        await tenantIdOf(c, AUDITOR_EMAIL),
        "e2e.concurrent_audit_teardown",
        () =>
          c.query(
            `UPDATE "User" SET roles = array_remove(roles, 'CONCURRENT_AUDITOR')
            WHERE email = $1`,
            [AUDITOR_EMAIL],
          ),
      ),
    );
  });

  test.describe("CAE sets up", () => {
    test.use({ storageState: CAE });

    test("loads RBI-aligned templates and assigns the auditor", async ({
      page,
    }) => {
      await page.goto("/concurrent-audit/templates");
      await page
        .getByRole("button", { name: "Load RBI-aligned templates" })
        .click();
      await expect(page.getByText(/standard template/).first()).toBeVisible();
      for (const area of [
        "Cash & vault",
        "Investments & treasury",
        "Advances",
        "Deposits & KYC/AML",
        "Off-balance sheet",
        "Revenue leakage",
      ]) {
        await expect(
          page.getByText(area, { exact: true }).first(),
        ).toBeVisible();
      }

      await page.goto("/concurrent-audit/assignments");
      await page.getByRole("button", { name: "New assignment" }).click();
      const auditorSelect = page.getByLabel("Concurrent auditor");
      const auditorValue = await auditorSelect
        .locator("option", { hasText: AUDITOR_EMAIL })
        .getAttribute("value");
      await auditorSelect.selectOption(auditorValue ?? "");
      await page.getByTestId("assignment-branch").selectOption({
        label: "BR012 · Wanowrie Branch",
      });
      await page.getByRole("button", { name: "Save assignment" }).click();
      await expect(page.getByText("Assignment saved")).toBeVisible();
      await expect(
        page.getByRole("cell", { name: BRANCH_LABEL }),
      ).toBeVisible();
    });
  });

  test.describe("Auditor records", () => {
    test.use({ storageState: AUDITOR });

    test("marks a pass by keyboard and escalates a serious irregularity", async ({
      page,
    }) => {
      await page.goto("/concurrent-audit");
      await page
        .getByRole("row", { name: BRANCH_LABEL })
        .getByRole("link")
        .click();
      await expect(page).toHaveURL(/\/concurrent-audit\/workbench\//);

      // Keyboard: focus the first cash checkpoint, press 1 for satisfactory.
      const first = page.getByTestId("checkpoint-CSH-01");
      await first.locator("[tabindex='0']").focus();
      await page.keyboard.press("1");
      await expect(first.getByText("Satisfactory")).toBeVisible();

      // Serious irregularity: 3 opens the band, amount + remarks, save.
      const second = page.getByTestId("checkpoint-CSH-02");
      await second.locator("[tabindex='0']").focus();
      await page.keyboard.press("3");
      await page.keyboard.type("250000");
      await second
        .getByLabel("Remarks · required")
        .fill("Vault left open with a single custodian during lunch hours.");
      await second.getByRole("button", { name: "Save and escalate" }).click();
      await expect(
        second.getByText(/Serious irregularity · escalated/),
      ).toBeVisible();
    });
  });

  test.describe("CAE reviews", () => {
    test.use({ storageState: CAE });

    test("sees the escalation in the register", async ({ page }) => {
      await page.goto("/concurrent-audit");
      const register = page.getByRole("region", {
        name: "Serious irregularities escalated",
      });
      await expect(register.getByText(BRANCH_LABEL).first()).toBeVisible();
      await expect(register.getByText(/CSH-02/).first()).toBeVisible();
    });
  });
});
