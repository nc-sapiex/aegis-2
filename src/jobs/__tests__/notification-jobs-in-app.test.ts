/**
 * The scheduled jobs that queue email rows directly also write the bell row,
 * inside the same transaction.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENGAGEMENT_A,
  OBSERVATION_A,
  TENANT_A,
  USER_A,
  USER_B,
} from "@/test/factories";

const MANAGER = "99999999-9999-4999-8999-999999999999";

const db = vi.hoisted(() => ({
  observationFindMany: vi.fn(),
  userFindMany: vi.fn(),
  queueFindFirst: vi.fn(),
  batchFindMany: vi.fn(),
  queueCreate: vi.fn(),
  inAppCreate: vi.fn(),
  batchUpdate: vi.fn(),
  transactions: 0,
}));

vi.mock("@/lib/prisma", () => ({
  prismaSystem: {
    tenant: {
      findMany: vi.fn(async () => [{ id: TENANT_A, name: "Bank" }]),
    },
  },
}));
vi.mock("@/data-access/prisma", () => ({
  prismaForTenant: vi.fn(() => ({
    observation: { findMany: db.observationFindMany },
    user: { findMany: db.userFindMany },
    notificationQueue: { findFirst: db.queueFindFirst },
    bmResponseBatch: { findMany: db.batchFindMany },
  })),
}));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(
    async (_actor: unknown, _action: unknown, fn: (tx: unknown) => unknown) => {
      db.transactions++;
      return fn({
        notificationQueue: { create: db.queueCreate },
        inAppNotification: { create: db.inAppCreate },
        bmResponseBatch: { update: db.batchUpdate },
      });
    },
  ),
  systemActor: vi.fn(() => ({ kind: "system" })),
}));

import { processDeadlineReminders } from "../deadline-reminder";
import { processOverdueEscalation } from "../overdue-escalation";
import { processRbiaOverdueEscalation } from "../rbia-overdue-escalation";

function bellRows() {
  return db.inAppCreate.mock.calls.map(
    (c) => (c as unknown as [{ data: Record<string, unknown> }])[0].data,
  );
}

describe("direct queue sites write bell rows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.transactions = 0;
    db.queueFindFirst.mockResolvedValue(null);
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("deadline reminder: one bell row per queued reminder, to the auditee screen", async () => {
    // Only the 7-day window finds an observation.
    db.observationFindMany
      .mockResolvedValueOnce([
        {
          id: OBSERVATION_A,
          title: "Cash gap",
          severity: "HIGH",
          dueDate: new Date("2026-12-16T00:00:00Z"),
          assignedToId: USER_B,
          assignedTo: { name: "B", email: "b@x" },
          branch: { name: "Andheri" },
        },
      ])
      .mockResolvedValue([]);

    await processDeadlineReminders();

    expect(db.queueCreate).toHaveBeenCalledTimes(1);
    expect(db.transactions).toBe(1);
    expect(bellRows()).toEqual([
      expect.objectContaining({
        tenantId: TENANT_A,
        recipientId: USER_B,
        type: "DEADLINE_REMINDER_7D",
        title: "Response due in 7 days: Cash gap, Andheri",
        href: `/auditee/${OBSERVATION_A}`,
      }),
    ]);
  });

  it("overdue escalation: assignee links to auditee, auditor and manager to findings", async () => {
    db.observationFindMany.mockResolvedValue([
      {
        id: OBSERVATION_A,
        title: "Cash gap",
        severity: "HIGH",
        dueDate: new Date(Date.now() - 3 * 86_400_000),
        assignedToId: USER_B,
        createdById: USER_A,
        assignedTo: { name: "B", email: "b@x" },
        createdBy: { name: "A", email: "a@x" },
        branch: { name: "Andheri" },
      },
    ]);
    db.userFindMany.mockResolvedValue([
      { id: MANAGER, name: "M", email: "m@x" },
    ]);

    await processOverdueEscalation();

    expect(db.queueCreate).toHaveBeenCalledTimes(3);
    const byRecipient = Object.fromEntries(
      bellRows().map((r) => [r.recipientId, r.href]),
    );
    expect(byRecipient).toEqual({
      [USER_B]: `/auditee/${OBSERVATION_A}`,
      [USER_A]: `/findings/${OBSERVATION_A}`,
      [MANAGER]: `/findings/${OBSERVATION_A}`,
    });
  });

  it("RBIA overdue: bell row per zonal auditor inside the batch transaction", async () => {
    db.batchFindMany.mockResolvedValue([
      {
        id: "batch-1",
        engagementId: ENGAGEMENT_A,
        deadline: new Date(Date.now() - 2 * 86_400_000),
        engagement: { branch: { name: "Andheri" } },
      },
    ]);
    db.userFindMany.mockResolvedValue([
      { id: USER_A, email: "a@x" },
      { id: USER_B, email: "b@x" },
    ]);

    await processRbiaOverdueEscalation();

    expect(db.transactions).toBe(1);
    expect(db.batchUpdate).toHaveBeenCalledTimes(1);
    expect(bellRows().map((r) => r.recipientId)).toEqual([USER_A, USER_B]);
    expect(bellRows()[0]).toMatchObject({
      type: "BM_BATCH_OVERDUE",
      href: `/audit-execution/${ENGAGEMENT_A}`,
    });
  });
});
