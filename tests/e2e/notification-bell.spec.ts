import { test, expect, type Page } from "@playwright/test";

/**
 * Top-bar notification bell (spec 2026-12-09 §3).
 *
 * Replays under every role project with no fixtures of its own: no seed
 * writes in-app rows, and a previous run (or retry) may already have marked
 * the user's rows read. So the live endpoint is only checked for shape and
 * scoping; the populated and empty popover states stub
 * GET /api/notifications with page.route. Mark-read server actions still run
 * for real; on ids that are not the user's they update nothing.
 *
 * /settings/notifications is the page every role may open.
 */

const PAGE = "/settings/notifications";
const API = /\/api\/notifications(\?.*)?$/;

type Item = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

function item(i: number, overrides: Partial<Item> = {}): Item {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    type: "OBSERVATION_ASSIGNED",
    title: `Observation assigned: Probe ${i}`,
    body: "HIGH",
    href: null,
    readAt: null,
    createdAt: new Date(Date.now() - i * 60_000).toISOString(),
    ...overrides,
  };
}

async function stubBell(
  page: Page,
  body: { unreadCount: number; items: Item[]; nextCursor: string | null },
) {
  await page.route(API, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    }),
  );
}

function bell(page: Page) {
  return page.getByRole("button", { name: /^Notifications, / });
}

test.describe("notification bell", () => {
  test("the bell's accessible name carries a real count", async ({ page }) => {
    await page.goto(PAGE);
    await expect(bell(page)).toBeVisible();
    await expect(bell(page)).toHaveAccessibleName(
      /^Notifications, (none|\d+) unread$/,
    );
    // The old placeholder announced the literal template text.
    await expect(
      page.getByRole("button", { name: "{count} notifications" }),
    ).toHaveCount(0);
  });

  test("the live endpoint returns the signed-in user's page", async ({
    page,
  }) => {
    await page.goto(PAGE);
    const res = await page.request.get("/api/notifications");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(typeof body.unreadCount).toBe("number");
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeLessThanOrEqual(20);

    const bad = await page.request.get("/api/notifications?cursor=nope");
    expect(bad.status()).toBe(400);
  });

  test("shows the empty state", async ({ page }) => {
    await stubBell(page, { unreadCount: 0, items: [], nextCursor: null });
    await page.goto(PAGE);

    await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
    await expect(page.getByTestId("notification-badge")).toHaveCount(0);
    await bell(page).click();
    await expect(page.getByText("No notifications yet.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Mark all read" }),
    ).toHaveCount(0);
  });

  test("caps the badge, lists rows, and marks all read", async ({ page }) => {
    const items = Array.from({ length: 12 }, (_, i) => item(i + 1));
    await stubBell(page, { unreadCount: 12, items, nextCursor: null });
    await page.goto(PAGE);

    await expect(bell(page)).toHaveAccessibleName("Notifications, 12 unread");
    await expect(page.getByTestId("notification-badge")).toHaveText("9+");

    await bell(page).click();
    const dialog = page.getByRole("dialog", { name: "Notifications" });
    await expect(
      dialog.getByText("Observation assigned: Probe 12"),
    ).toBeVisible();
    await expect(dialog.getByText(/min ago/).first()).toBeVisible();

    // From here a poll or focus refetch must see the read state, or it would
    // put the stubbed unread count back.
    await page.unroute(API);
    await stubBell(page, {
      unreadCount: 0,
      items: items.map((i) => ({ ...i, readAt: new Date().toISOString() })),
      nextCursor: null,
    });
    await dialog.getByRole("button", { name: "Mark all read" }).click();
    await expect(page.getByTestId("notification-badge")).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Mark all read" }),
    ).toHaveCount(0);
  });

  test("clicking a row marks it read and opens its link", async ({ page }) => {
    await stubBell(page, {
      unreadCount: 1,
      items: [item(1, { href: `${PAGE}?from=bell` })],
      nextCursor: null,
    });
    await page.goto(PAGE);
    await expect(page.getByTestId("notification-badge")).toHaveText("1");

    await bell(page).click();
    // The mark-read server action posts to the current page.
    const markRead = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        new URL(req.url()).pathname === PAGE &&
        req.headers()["next-action"] !== undefined,
    );
    await page
      .getByRole("dialog", { name: "Notifications" })
      .getByRole("button", { name: /Probe 1/ })
      .click();

    await markRead;
    await expect(page).toHaveURL(/from=bell/);
  });
});
