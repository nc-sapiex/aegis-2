/**
 * Bell reads and read-state are scoped to the session user and tenant.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fakeSession,
  OBSERVATION_A,
  TENANT_A,
  TENANT_B,
  USER_A,
  USER_B,
} from "@/test/factories";

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/data-access/prisma", () => ({
  prismaForTenant: vi.fn(() => ({ inAppNotification: db })),
}));

import {
  IN_APP_PAGE_SIZE,
  listInAppNotifications,
  markAllInAppNotificationsRead,
  markInAppNotificationRead,
} from "../in-app-notifications";

function row(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    tenantId: TENANT_A,
    recipientId: USER_A,
    type: "OBSERVATION_ASSIGNED",
    title: `T${i}`,
    body: null,
    href: null,
    readAt: null,
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 100 - i)),
    ...overrides,
  };
}

describe("in-app notification DAL", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.count.mockResolvedValue(2);
  });

  it("lists only the session user's rows, newest first", async () => {
    db.findMany.mockResolvedValue([row(1), row(2)]);

    const page = await listInAppNotifications(fakeSession() as never);

    const args = db.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenantId: TENANT_A, recipientId: USER_A });
    expect(args.take).toBe(IN_APP_PAGE_SIZE + 1);
    expect(db.count.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_A,
      recipientId: USER_A,
      readAt: null,
    });
    expect(page.unreadCount).toBe(2);
    expect(page.items.map((i) => i.title)).toEqual(["T1", "T2"]);
    expect(page.items[0]).not.toHaveProperty("tenantId");
    expect(page.items[0]).not.toHaveProperty("recipientId");
    expect(page.nextCursor).toBeNull();
  });

  it("returns a cursor when there are older rows", async () => {
    db.findMany.mockResolvedValue(
      Array.from({ length: IN_APP_PAGE_SIZE + 1 }, (_, i) => row(i + 1)),
    );

    const page = await listInAppNotifications(fakeSession() as never);

    expect(page.items).toHaveLength(IN_APP_PAGE_SIZE);
    expect(page.nextCursor).toBe(page.items.at(-1)!.id);
  });

  it("resolves the cursor against the session user's own rows", async () => {
    const anchor = row(5);
    db.findFirst.mockResolvedValue({
      id: anchor.id,
      createdAt: anchor.createdAt,
    });
    db.findMany.mockResolvedValue([row(6)]);

    await listInAppNotifications(fakeSession() as never, {
      cursor: anchor.id,
    });

    expect(db.findFirst.mock.calls[0][0].where).toEqual({
      id: anchor.id,
      tenantId: TENANT_A,
      recipientId: USER_A,
    });
    expect(db.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_A,
      recipientId: USER_A,
      OR: [
        { createdAt: { lt: anchor.createdAt } },
        { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ],
    });
  });

  it("returns an empty page for a cursor that is not the user's", async () => {
    db.findFirst.mockResolvedValue(null);

    const page = await listInAppNotifications(fakeSession() as never, {
      cursor: OBSERVATION_A,
    });

    expect(page.items).toEqual([]);
    expect(page.nextCursor).toBeNull();
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ["tenant", { tenantId: TENANT_B }],
    ["recipient", { recipientId: USER_B }],
  ])("throws on a row from another %s", async (_label, overrides) => {
    db.findMany.mockResolvedValue([row(1, overrides)]);
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      listInAppNotifications(fakeSession() as never),
    ).rejects.toThrow("Data isolation violation detected");
  });

  it("marks one read only when it is the user's and unread", async () => {
    db.updateMany.mockResolvedValue({ count: 1 });

    expect(
      await markInAppNotificationRead(fakeSession() as never, OBSERVATION_A),
    ).toBe(1);
    const args = db.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({
      id: OBSERVATION_A,
      tenantId: TENANT_A,
      recipientId: USER_A,
      readAt: null,
    });
    expect(args.data.readAt).toBeInstanceOf(Date);
  });

  it("marks all of the user's unread rows read", async () => {
    db.updateMany.mockResolvedValue({ count: 4 });

    expect(await markAllInAppNotificationsRead(fakeSession() as never)).toBe(
      4,
    );
    expect(db.updateMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_A,
      recipientId: USER_A,
      readAt: null,
    });
  });
});
