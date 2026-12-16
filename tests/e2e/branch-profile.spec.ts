import { test, expect } from "@playwright/test";

/**
 * Admin → Branch Profiles: business lines. BR004 is seeded without lockers
 * and with no loan products (prisma/seed.ts). It changes that branch, so it
 * runs once, in the cae project; `check()` keeps a local re-run idempotent.
 */
test.describe("as a system admin", () => {
  test.use({ storageState: "playwright/.auth/system-admin.json" });
  test.beforeEach(() => {
    test.skip(
      test.info().project.name !== "cae",
      "mutates data; runs once, in the cae project",
    );
  });

  test("admin records a branch's business lines @smoke", async ({ page }) => {
    await page.goto("/admin/branches");
    await expect(
      page.getByRole("heading", { name: "Branch Profiles" }),
    ).toBeVisible();

    const row = page.getByRole("row", { name: /BR004/ });
    await row.getByRole("button", { name: "Edit branch profile" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText("Applies to engagements created from now on."),
    ).toBeVisible();
    await dialog.getByRole("switch", { name: "Safe deposit lockers" }).check();
    await dialog.getByRole("checkbox", { name: "Gold" }).check();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();

    await expect(row).toContainText("Safe deposit lockers");
    await expect(row).toContainText("Gold");

    // Reopening shows the saved values.
    await row.getByRole("button", { name: "Edit branch profile" }).click();
    await expect(
      dialog.getByRole("switch", { name: "Safe deposit lockers" }),
    ).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: "Gold" })).toBeChecked();
  });
});
