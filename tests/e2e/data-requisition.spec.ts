import { test, expect, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

/**
 * Pre-audit data requisition, through the real UI (spec 2026-12-09 §2):
 * audit manager starts from template and sends → the branch's Branch Head
 * answers items → the auditor accepts the submitted one.
 *
 * ── Fixtures ───────────────────────────────────────────────────────────────
 * No seed carries what this needs: every seeded engagement is past
 * TEAM_ASSIGNED (a requisition can only be started before fieldwork), and no
 * seeded user is a BRANCH_HEAD. So `beforeAll` inserts, as the database
 * owner, one PLANNED engagement on a seeded branch and one Branch Head
 * assigned to it. The Branch Head's credential row reuses the seeded
 * auditee's password hash, so it signs in with the same TEST_PASSWORD.
 * Three of the inserted tables carry the audit trigger, so the insert runs in
 * one transaction with the session GUCs set, exactly as withAuditedMutation
 * does. Raw `pg`, not the Prisma client — see core-cycle.spec.ts on why the
 * generated client cannot load in Playwright's spec loader.
 *
 * ── Runs once ─────────────────────────────────────────────────────────────
 * The role projects replay every spec; this one creates rows, so it runs in
 * the `manager` project only (priya.sharma, CAE + Audit Manager, tenant-wide
 * requisition:manage) and skips everywhere else. It also skips when
 * DATABASE_OWNER_URL is absent (only CI's e2e job sets it).
 *
 * ── Not covered ───────────────────────────────────────────────────────────
 * File attachment: the presigned PUT needs an object store, which CI's e2e
 * stack does not run (core-cycle.spec.ts, Gap 2). The upload-intent path is
 * covered by the unit and integration suites instead.
 *
 * Sign-ins: one extra (the Branch Head) on top of auth.setup.ts's seven
 * distinct emails. With CI's two retries that is exactly the 10-per-15-
 * minutes cap; a further sign-in anywhere in this project would exceed it.
 */

const TEST_PASSWORD = "TestPassword123!";
const MANAGER_EMAIL = "priya.sharma@apexbank.example";
const SEEDED_AUDITEE_EMAIL = "vikram.kulkarni@apexbank.example";

/** First two items of src/data/seed/requisition-template.json. */
const FIRST_ITEM = "Trial balance as on the audit date";
const SECOND_ITEM = "General ledger and balance sheet";

type Fixture = {
  engagementId: string;
  branchName: string;
  branchHeadEmail: string;
};

async function insertFixture(): Promise<Fixture> {
  const client = new Client({
    connectionString: process.env.DATABASE_OWNER_URL,
  });
  await client.connect();
  const stamp = Date.now();
  try {
    await client.query("BEGIN");
    const manager = await client.query<{ id: string; tenantId: string }>(
      `SELECT id, "tenantId" FROM "User" WHERE email = $1`,
      [MANAGER_EMAIL],
    );
    const { id: managerId, tenantId } = manager.rows[0];

    // The audit trigger reads these; withAuditedMutation sets the same three.
    await client.query(`SELECT set_config('app.current_action', $1, TRUE)`, [
      "e2e.requisition_fixture_created",
    ]);
    await client.query(`SELECT set_config('app.current_tenant_id', $1, TRUE)`, [
      tenantId,
    ]);
    await client.query(`SELECT set_config('app.current_user_id', $1, TRUE)`, [
      managerId,
    ]);

    const branch = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM "Branch" WHERE "tenantId" = $1::uuid ORDER BY code LIMIT 1`,
      [tenantId],
    );
    const { id: branchId, name: branchName } = branch.rows[0];

    let plan = await client.query<{ id: string }>(
      `SELECT id FROM "AuditPlan" WHERE "tenantId" = $1::uuid ORDER BY "createdAt" DESC LIMIT 1`,
      [tenantId],
    );
    if (plan.rows.length === 0) {
      plan = await client.query<{ id: string }>(
        `INSERT INTO "AuditPlan" ("tenantId", year, quarter, "updatedAt")
         VALUES ($1::uuid, 2099, 'Q1_APR_JUN', now()) RETURNING id`,
        [tenantId],
      );
    }

    const engagement = await client.query<{ id: string }>(
      `INSERT INTO "AuditEngagement"
         ("tenantId", "auditPlanId", "branchId", status, "auditNumber", "auditType", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'PLANNED', $4, 'RBIA', now())
       RETURNING id`,
      [tenantId, plan.rows[0].id, branchId, `E2E-REQ-${stamp}`],
    );

    const branchHeadEmail = `e2e-branch-head-${stamp}@apexbank.example`;
    const branchHead = await client.query<{ id: string }>(
      `INSERT INTO "User"
         (email, name, "emailVerified", roles, "tenantId", status, "updatedAt")
       VALUES ($1, 'E2E Branch Head', true, ARRAY['BRANCH_HEAD']::"Role"[], $2::uuid, 'ACTIVE', now())
       RETURNING id`,
      [branchHeadEmail, tenantId],
    );
    const branchHeadId = branchHead.rows[0].id;

    const copied = await client.query(
      `INSERT INTO "Account" ("userId", "accountId", "providerId", password, "updatedAt")
       SELECT $1::uuid, $1::text, 'credential', a.password, now()
         FROM "Account" a JOIN "User" u ON u.id = a."userId"
        WHERE u.email = $2 AND a."providerId" = 'credential'`,
      [branchHeadId, SEEDED_AUDITEE_EMAIL],
    );
    if (copied.rowCount !== 1) {
      throw new Error("Could not copy the seeded auditee's credential row");
    }

    await client.query(
      `INSERT INTO "UserBranchAssignment" ("userId", "branchId", "tenantId")
       VALUES ($1::uuid, $2::uuid, $3::uuid)`,
      [branchHeadId, branchId, tenantId],
    );

    await client.query("COMMIT");
    return {
      engagementId: engagement.rows[0].id,
      branchName,
      branchHeadEmail,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

/** The requisition the manager just sent, by engagement (unique). */
async function requisitionIdFor(engagementId: string): Promise<string> {
  const client = new Client({
    connectionString: process.env.DATABASE_OWNER_URL,
  });
  await client.connect();
  try {
    const result = await client.query<{ id: string }>(
      `SELECT id FROM "DataRequisition" WHERE "engagementId" = $1::uuid`,
      [engagementId],
    );
    return result.rows[0].id;
  } finally {
    await client.end();
  }
}

async function signInAsBranchHead(
  browser: Browser,
  baseURL: string | undefined,
  email: string,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.waitForSelector("input#email", { timeout: 15000 });
  await page.fill("input#email", email);
  await page.fill("input#password", TEST_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 15000,
  });
  return page;
}

test.describe.serial("data requisition", () => {
  test.use({ storageState: "playwright/.auth/manager.json" });

  let fixture: Fixture;
  let branchPage: Page;

  test.beforeAll(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "manager",
      "Creates rows; runs once, in the manager project",
    );
    test.skip(
      !process.env.DATABASE_OWNER_URL,
      "DATABASE_OWNER_URL is needed to insert the fixture",
    );
    fixture = await insertFixture();
  });

  test.afterAll(async () => {
    await branchPage?.context().close();
  });

  test("audit manager starts from template and sends", async ({ page }) => {
    await page.goto(
      `/audit-execution/${fixture.engagementId}/rbia/requisition`,
    );
    await expect(
      page.getByRole("link", { name: "Requisition", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Start from template" }).click();
    await expect(
      page.getByRole("textbox", { name: "Item 1 title" }),
    ).toHaveValue(FIRST_ITEM);

    await page.getByRole("button", { name: "Send to branch" }).click();
    await expect(page.getByRole("status")).toHaveText(
      // A CI retry adds a second Branch Head to the same seeded branch.
      /Sent to \d+ Branch Heads?\./,
    );
    await expect(
      // Shown twice: the engagement header line and the tab's summary.
      page.getByText(/Requisition: 0 of \d+ received/).first(),
    ).toBeVisible();
  });

  test("a user without requisition:respond is refused the branch pages", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      storageState: "playwright/.auth/auditee.json",
    });
    try {
      const page = await context.newPage();
      await page.goto("/auditee/requisitions");
      await expect(page).toHaveURL(/unauthorized=true/);
    } finally {
      await context.close();
    }
  });

  test("the branch's Branch Head answers two items", async ({
    browser,
    baseURL,
  }) => {
    branchPage = await signInAsBranchHead(
      browser,
      baseURL,
      fixture.branchHeadEmail,
    );
    await branchPage.goto("/auditee/requisitions");
    await expect(
      branchPage
        .getByRole("link", { name: fixture.branchName, exact: true })
        .first(),
    ).toBeVisible();

    // A CI retry re-runs beforeAll on the same seeded branch, so the list can
    // hold an earlier attempt's requisition too; open this run's by id.
    const requisitionId = await requisitionIdFor(fixture.engagementId);
    await branchPage.goto(`/auditee/requisitions/${requisitionId}`);

    const first = branchPage.getByRole("group", { name: FIRST_ITEM });
    await first.getByRole("button", { name: "Submitted", exact: true }).click();
    await expect(branchPage.getByRole("status")).toHaveText(
      "Marked submitted.",
    );
    await expect(first.getByText("Submitted", { exact: true })).toBeVisible();

    const second = branchPage.getByRole("group", { name: SECOND_ITEM });
    await second
      .getByRole("button", { name: "Not available", exact: true })
      .click();
    await second.getByRole("textbox").fill("Not maintained at this branch.");
    await second.getByRole("button", { name: "Mark not available" }).click();
    await expect(branchPage.getByRole("status")).toHaveText(
      "Marked not available.",
    );
    await expect(
      branchPage.getByText(/Requisition: 2 of \d+ received/),
    ).toBeVisible();
  });

  test("the auditor accepts the submitted item", async ({ page }) => {
    await page.goto(
      `/audit-execution/${fixture.engagementId}/rbia/requisition`,
    );
    const first = page.getByRole("group", { name: FIRST_ITEM });
    await first.getByRole("button", { name: "Accept" }).click();
    await expect(page.getByRole("status")).toHaveText("Accepted.");
    await expect(first.getByText("Accepted", { exact: true })).toBeVisible();

    // Close stays disabled while other items are still requested.
    await expect(
      page.getByRole("button", { name: "Close requisition" }),
    ).toBeDisabled();
  });
});
