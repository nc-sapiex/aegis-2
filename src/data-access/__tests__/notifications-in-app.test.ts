/**
 * createNotification writes the bell row in the same transaction as the
 * email queue row, and only email-only types skip it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fakeSession,
  OBSERVATION_A,
  TENANT_A,
  USER_B,
} from "@/test/factories";

const { queueCreate, inAppCreate, txSeen } = vi.hoisted(() => ({
  queueCreate: vi.fn(async () => ({ id: "queue-1" })),
  inAppCreate: vi.fn(async () => ({ id: "bell-1" })),
  txSeen: [] as unknown[],
}));

vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(
    async (_actor: unknown, _action: unknown, fn: (tx: unknown) => unknown) => {
      const tx = {
        notificationQueue: { create: queueCreate },
        inAppNotification: { create: inAppCreate },
      };
      txSeen.push(tx);
      return fn(tx);
    },
  ),
  userActor: vi.fn(() => ({ kind: "user" })),
  systemActor: vi.fn(() => ({ kind: "system" })),
}));

import { createNotification } from "../notifications";

describe("createNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txSeen.length = 0;
  });

  it("writes the queue row and the bell row in one transaction", async () => {
    const result = await createNotification(fakeSession() as never, {
      recipientId: USER_B,
      type: "OBSERVATION_ASSIGNED",
      payload: { observationId: OBSERVATION_A, observationTitle: "Cash gap" },
    });

    expect(result).toEqual({ id: "queue-1" });
    expect(txSeen).toHaveLength(1);
    expect(queueCreate).toHaveBeenCalledTimes(1);
    expect(inAppCreate).toHaveBeenCalledWith({
      data: {
        tenantId: TENANT_A,
        recipientId: USER_B,
        type: "OBSERVATION_ASSIGNED",
        title: "Observation assigned: Cash gap",
        body: null,
        href: `/auditee/${OBSERVATION_A}`,
      },
    });
  });

  it("writes no bell row for a digest", async () => {
    await createNotification(fakeSession() as never, {
      recipientId: USER_B,
      type: "WEEKLY_DIGEST",
      payload: {},
      batchKey: "weekly",
    });

    expect(queueCreate).toHaveBeenCalledTimes(1);
    expect(inAppCreate).not.toHaveBeenCalled();
  });
});
