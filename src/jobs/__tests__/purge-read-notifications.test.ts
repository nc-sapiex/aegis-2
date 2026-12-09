import { beforeEach, describe, expect, it, vi } from "vitest";
import { TENANT_A, TENANT_B } from "@/test/factories";

const { tenantFindMany, deleteMany, forTenant } = vi.hoisted(() => {
  const deleteMany = vi.fn();
  return {
    tenantFindMany: vi.fn(),
    deleteMany,
    forTenant: vi.fn(() => ({ inAppNotification: { deleteMany } })),
  };
});

vi.mock("@/lib/prisma", () => ({
  prismaSystem: { tenant: { findMany: tenantFindMany } },
}));
vi.mock("@/data-access/prisma", () => ({ prismaForTenant: forTenant }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

import {
  purgeCutoff,
  purgeReadNotifications,
} from "../purge-read-notifications";

const NOW = new Date("2026-12-09T00:00:00.000Z");

describe("purgeReadNotifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tenantFindMany.mockResolvedValue([{ id: TENANT_A }, { id: TENANT_B }]);
  });

  it("cuts off at 90 days", () => {
    expect(purgeCutoff(NOW).toISOString()).toBe("2026-09-10T00:00:00.000Z");
  });

  it("deletes only read rows older than the cutoff, per tenant", async () => {
    deleteMany.mockResolvedValueOnce({ count: 3 }).mockResolvedValueOnce({
      count: 2,
    });

    const purged = await purgeReadNotifications(NOW);

    expect(purged).toBe(5);
    expect(forTenant).toHaveBeenNthCalledWith(1, TENANT_A);
    expect(forTenant).toHaveBeenNthCalledWith(2, TENANT_B);
    expect(deleteMany.mock.calls[0][0]).toEqual({
      where: {
        tenantId: TENANT_A,
        readAt: { not: null },
        createdAt: { lt: purgeCutoff(NOW) },
      },
    });
    expect(deleteMany.mock.calls[1][0].where.tenantId).toBe(TENANT_B);
  });

  it("keeps going when one tenant fails", async () => {
    deleteMany
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ count: 1 });

    expect(await purgeReadNotifications(NOW)).toBe(1);
    expect(deleteMany).toHaveBeenCalledTimes(2);
  });
});
