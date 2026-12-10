/**
 * In-app notification bell against a real database (spec 2026-12-09 §3).
 *
 * - The bell row is written even when the recipient turned email off.
 * - The read path and mark-read actions only ever touch the session user's
 *   rows.
 * - RLS keeps one tenant's bell rows invisible and unwritable to another.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createTenantClient } from "@/lib/tenant-client";
import { prisma } from "@/lib/prisma";
import {
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
} from "../../../tests/integration/harness";

async function bellRow(
  tenantId: string,
  recipientId: string,
  title: string,
  readAt: Date | null = null,
) {
  return withFixtures(() =>
    integrationOwner.inAppNotification.create({
      data: {
        tenantId,
        recipientId,
        type: "OBSERVATION_ASSIGNED",
        title,
        readAt,
      },
      select: { id: true },
    }),
  );
}

function readAtOf(id: string) {
  return integrationOwner.inAppNotification
    .findUniqueOrThrow({ where: { id }, select: { readAt: true } })
    .then((r) => r.readAt);
}

function request(query = "") {
  return new NextRequest(`http://localhost:3000/api/notifications${query}`);
}

describe("in-app notifications", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("writes the bell row even when the recipient has email disabled", async () => {
    const tenant = await createTenant();
    const auditor = await createUser(tenant.id, ["AUDITOR"]);
    const auditee = await createUser(tenant.id, ["AUDITEE"]);
    await withFixtures(() =>
      integrationOwner.notificationPreference.create({
        data: {
          userId: auditee.id,
          tenantId: tenant.id,
          emailEnabled: false,
          digestPreference: "none",
        },
      }),
    );

    const { createNotification } = await import("@/data-access/notifications");
    const observationId = "3f1d2c4b-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
    await createNotification(
      fakeSession({
        id: auditor.id,
        tenantId: tenant.id,
        roles: ["AUDITOR"],
      }) as never,
      {
        recipientId: auditee.id,
        type: "OBSERVATION_ASSIGNED",
        payload: { observationId, observationTitle: "Cash gap" },
      },
    );

    const bell = await integrationOwner.inAppNotification.findMany({
      where: { recipientId: auditee.id },
    });
    expect(bell).toHaveLength(1);
    expect(bell[0]).toMatchObject({
      tenantId: tenant.id,
      type: "OBSERVATION_ASSIGNED",
      title: "Observation assigned: Cash gap",
      href: `/auditee/${observationId}`,
      readAt: null,
    });
    // The email queue row commits in the same transaction.
    expect(
      await integrationOwner.notificationQueue.count({
        where: { recipientId: auditee.id },
      }),
    ).toBe(1);
  });

  it("never lets user A read or mark user B's rows", async () => {
    const tenant = await createTenant();
    const alice = await createUser(tenant.id, ["AUDITEE"]);
    const bob = await createUser(tenant.id, ["AUDITEE"]);
    const aliceRow = await bellRow(tenant.id, alice.id, "For Alice");
    const bobRow = await bellRow(tenant.id, bob.id, "For Bob");

    mockSessionModule(
      fakeSession({ id: alice.id, tenantId: tenant.id, roles: ["AUDITEE"] }),
    );
    const { GET } = await import("@/app/api/notifications/route");
    const { markNotificationRead, markAllNotificationsRead } =
      await import("@/actions/notifications/mark-read");

    const res = await GET(request());
    expect(res.status).toBe(200);
    const page = await res.json();
    expect(page.unreadCount).toBe(1);
    expect(page.items.map((i: { id: string }) => i.id)).toEqual([aliceRow.id]);

    // Bob's id as a cursor yields nothing, not a slice of Bob's list.
    const cursorRes = await GET(request(`?cursor=${bobRow.id}`));
    expect((await cursorRes.json()).items).toEqual([]);

    expect(await markNotificationRead(bobRow.id)).toEqual({
      success: true,
      data: { updated: 0 },
    });
    expect(await readAtOf(bobRow.id)).toBeNull();

    expect(await markAllNotificationsRead()).toEqual({
      success: true,
      data: { updated: 1 },
    });
    expect(await readAtOf(aliceRow.id)).not.toBeNull();
    expect(await readAtOf(bobRow.id)).toBeNull();
  });

  it("isolates bell rows between tenants under RLS", async () => {
    const tenantA = (await createTenant("Bank A")).id;
    const tenantB = (await createTenant("Bank B")).id;
    const userA = await createUser(tenantA, ["CAE"]);
    const userB = await createUser(tenantB, ["CAE"]);
    await bellRow(tenantA, userA.id, "A's row");
    const rowB = await bellRow(tenantB, userB.id, "B's row");

    const asA = createTenantClient(prisma, tenantA);
    expect(
      await asA.inAppNotification.findMany({ where: { tenantId: tenantB } }),
    ).toEqual([]);
    expect(await asA.inAppNotification.count({ where: {} })).toBe(1);

    await expect(
      asA.inAppNotification.create({
        data: {
          tenantId: tenantB,
          recipientId: userB.id,
          type: "OBSERVATION_ASSIGNED",
          title: "Sneaky",
        },
      }),
    ).rejects.toThrow(/row-level security policy/);

    const { count } = await asA.inAppNotification.updateMany({
      where: { id: rowB.id },
      data: { readAt: new Date() },
    });
    expect(count).toBe(0);
    expect(await readAtOf(rowB.id)).toBeNull();

    // Same id through the action, signed in to tenant A as A's user.
    mockSessionModule(
      fakeSession({ id: userA.id, tenantId: tenantA, roles: ["CAE"] }),
    );
    const { markNotificationRead } =
      await import("@/actions/notifications/mark-read");
    expect(await markNotificationRead(rowB.id)).toEqual({
      success: true,
      data: { updated: 0 },
    });
    expect(await readAtOf(rowB.id)).toBeNull();
  });
});
