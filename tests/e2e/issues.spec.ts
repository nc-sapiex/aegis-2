import { test, expect } from "@playwright/test";
import { Client } from "pg";
import { tenantIdOf, withTenantAuditContext } from "./audit-context";

/**
 * M12 Issue & Action Management through the real UI.
 *
 * Needs `pnpm db:seed` (Apex bank users) and DATABASE_OWNER_URL. The issues
 * module is behind the `issues` flag, so beforeAll switches it on for the
 * CAE's tenant (tenant.settings.features) with raw `pg` — the generated
 * Prisma client does not load under Playwright's spec transform (see
 * core-cycle.spec.ts). The flag is left on: this spec replays once per role
 * project, possibly in parallel, and turning it off would race a sibling run.
 */

const CAE_EMAIL = "priya.sharma@apexbank.example";

async function enableIssuesFlag(): Promise<void> {
  const connectionString = process.env.DATABASE_OWNER_URL;
  if (!connectionString) {
    throw new Error("DATABASE_OWNER_URL is not set — cannot enable the flag");
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const tenantId = await tenantIdOf(client, CAE_EMAIL);
    await withTenantAuditContext(client, tenantId, "e2e.issues_flag_set", () =>
      client.query(
        `UPDATE "Tenant" t
          SET settings = jsonb_set(
                COALESCE(t.settings::jsonb, '{}'::jsonb),
                '{features}',
                (SELECT to_jsonb(ARRAY(
                   SELECT DISTINCT f FROM jsonb_array_elements_text(
                     COALESCE(t.settings::jsonb -> 'features', '[]'::jsonb)
                       || '["issues"]'::jsonb) AS f)))
              )
         FROM "User" u
        WHERE u."tenantId" = t.id AND u.email = $1`,
        [CAE_EMAIL],
      ),
    );
  } finally {
    await client.end();
  }
}

test.beforeAll(async () => {
  await enableIssuesFlag();
});

test.describe.serial("issues module as CAE", () => {
  test.use({ storageState: "playwright/.auth/cae.json" });

  const title = `RBI para 4.2 cash retention breach ${Date.now()}`;
  let issueUrl = "";

  test("Board view renders the consolidated summary", async ({ page }) => {
    await page.goto("/issues");
    await expect(
      page.getByRole("heading", { level: 1, name: "Issues" }),
    ).toBeVisible();
    await expect(page.getByRole("table").first()).toBeVisible();
    await expect(page.getByText("By source")).toBeVisible();
    await expect(page.getByText("By severity")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Issues", exact: true }).first(),
    ).toBeVisible();
  });

  test("raises an RBI-inspection issue", async ({ page }) => {
    await page.goto("/issues/new");
    await page.getByLabel("Title").fill(title);
    await page
      .getByLabel("Description")
      .fill("Cash retained above the approved limit on 6 days.");
    await page
      .getByLabel("Source", { exact: true })
      .selectOption("RBI_INSPECTION");
    await page
      .getByLabel(/source reference/i)
      .fill("RBI inspection 2025-26, para 4.2");
    await page.getByLabel("Severity").selectOption("HIGH");
    await page.getByRole("button", { name: "Raise issue" }).click();

    await expect(page).toHaveURL(/\/issues\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText(/ISS-\d{4}-\d{4}/)).toBeVisible();
    issueUrl = page.url();
  });

  test("adds an action plan and a milestone", async ({ page }) => {
    test.skip(!issueUrl, "depends on the previous test");
    await page.goto(issueUrl);

    await page.getByText("Add action plan").click();
    await page
      .getByLabel("Corrective action")
      .fill("Revise cash retention limit");
    await page
      .getByLabel("Description", { exact: true })
      .last()
      .fill("Board to approve revised limits; branch to remit excess daily.");
    const owner = page.getByLabel("Owner").last();
    await owner.selectOption({ index: 1 });
    await page.getByLabel("Due date").fill("2027-03-31");
    await page.getByRole("button", { name: "Add plan" }).click();
    await expect(page.getByRole("status")).toHaveText("Action plan added.");
    await expect(
      page.getByRole("heading", {
        level: 3,
        name: "Revise cash retention limit",
      }),
    ).toBeVisible();
    await expect(page.getByText(/action planned/i).first()).toBeVisible();

    await page.getByText("Add milestone").click();
    await page
      .getByLabel("Milestone", { exact: true })
      .fill("Board approval obtained");
    await page.getByLabel("Target date").fill("2027-01-31");
    await page.getByLabel("Weight %").fill("100");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");
    await expect(
      page.getByRole("cell", { name: "Board approval obtained" }),
    ).toBeVisible();
  });

  test("the issue appears in the register filtered by source", async ({
    page,
  }) => {
    await page.goto("/issues?view=open&source=RBI_INSPECTION");
    await expect(page.getByRole("cell", { name: title })).toBeVisible();
  });
});

test.describe("issues module guard", () => {
  test.use({ storageState: "playwright/.auth/auditee.json" });

  test("an auditee without issue:read is turned away", async ({ page }) => {
    await page.goto("/issues");
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  });
});
