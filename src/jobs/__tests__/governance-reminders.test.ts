import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  tenantFindMany: vi.fn(),
  userFindMany: vi.fn(),
  policyFindMany: vi.fn(),
  reviewItemFindMany: vi.fn(),
  completionFindMany: vi.fn(),
  actionFindMany: vi.fn(),
  notificationFindMany: vi.fn(),
  notificationCreateMany: vi.fn(),
  isFeatureEnabled: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prismaSystem: { tenant: { findMany: db.tenantFindMany } },
}));
vi.mock("@/data-access/prisma", () => ({
  prismaForTenant: vi.fn(() => ({
    user: { findMany: db.userFindMany },
    policyDocument: { findMany: db.policyFindMany },
    boardReviewItem: { findMany: db.reviewItemFindMany },
    boardReviewCompletion: { findMany: db.completionFindMany },
    committeeActionItem: { findMany: db.actionFindMany },
    inAppNotification: { findMany: db.notificationFindMany },
  })),
}));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(
    async (_actor: unknown, _action: unknown, fn: (tx: unknown) => unknown) =>
      fn({ inAppNotification: { createMany: db.notificationCreateMany } }),
  ),
  systemActor: (tenantId: string) => ({ kind: "system", tenantId }),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotifications: vi.fn(
    async (
      tx: { inAppNotification: { createMany: (a: unknown) => unknown } },
      inputs: unknown[],
    ) => tx.inAppNotification.createMany({ data: inputs }),
  ),
}));
vi.mock("@/data-access/feature-flags", () => ({
  isFeatureEnabled: db.isFeatureEnabled,
}));

import {
  processGovernanceReminders,
  remindTenant,
} from "../governance-reminders";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = day("2026-11-20");

function sentRows() {
  return db.notificationCreateMany.mock.calls.flatMap(
    (c) => (c[0] as { data: Record<string, string>[] }).data,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.userFindMany.mockResolvedValue([
    { id: OWNER, roles: ["AUDIT_MANAGER"] },
    { id: CAE, roles: ["CAE"] },
  ]);
  db.policyFindMany.mockResolvedValue([]);
  db.reviewItemFindMany.mockResolvedValue([]);
  db.completionFindMany.mockResolvedValue([]);
  db.actionFindMany.mockResolvedValue([]);
  db.notificationFindMany.mockResolvedValue([]);
});

describe("remindTenant", () => {
  it("reminds the owner of a policy due within 7 days", async () => {
    db.policyFindMany.mockResolvedValue([
      {
        id: "p1",
        name: "Credit Policy",
        ownerId: OWNER,
        reviewDueDate: day("2026-11-25"),
      },
    ]);
    expect(await remindTenant(T1, TODAY)).toBe(1);
    expect(sentRows()).toEqual([
      expect.objectContaining({
        recipientId: OWNER,
        type: "policy.review_due_7",
        href: "/governance/policies/p1",
      }),
    ]);
  });

  it("falls back to policy:manage holders when the policy has no owner", async () => {
    db.policyFindMany.mockResolvedValue([
      {
        id: "p2",
        name: "IT Policy",
        ownerId: null,
        reviewDueDate: day("2026-11-01"),
      },
    ]);
    await remindTenant(T1, TODAY);
    expect(sentRows().map((r) => [r.recipientId, r.type])).toEqual([
      [CAE, "policy.review_overdue"],
    ]);
  });

  it("does not repeat a reminder already sent this cycle", async () => {
    db.policyFindMany.mockResolvedValue([
      {
        id: "p1",
        name: "Credit Policy",
        ownerId: OWNER,
        reviewDueDate: day("2026-11-25"),
      },
    ]);
    db.notificationFindMany.mockResolvedValue([
      {
        recipientId: OWNER,
        type: "policy.review_due_7",
        href: "/governance/policies/p1",
        createdAt: day("2026-11-18"),
      },
    ]);
    expect(await remindTenant(T1, TODAY)).toBe(0);
    expect(db.notificationCreateMany).not.toHaveBeenCalled();
  });

  it("sends a reminder again in a later review cycle", async () => {
    db.policyFindMany.mockResolvedValue([
      {
        id: "p1",
        name: "Credit Policy",
        ownerId: OWNER,
        reviewDueDate: day("2026-11-25"),
      },
    ]);
    db.notificationFindMany.mockResolvedValue([
      {
        recipientId: OWNER,
        type: "policy.review_due_7",
        href: "/governance/policies/p1",
        createdAt: day("2025-11-20"),
      },
    ]);
    expect(await remindTenant(T1, TODAY)).toBe(1);
  });

  it("tells board:reporting holders about overdue mandated reviews and owners about overdue actions", async () => {
    db.reviewItemFindMany.mockResolvedValue([
      {
        id: "r1",
        title: "Asset quality",
        frequency: "QUARTERLY",
        dueDayOffset: 45,
        createdAt: day("2026-04-01"),
      },
    ]);
    db.completionFindMany.mockResolvedValue([
      {
        reviewItemId: "r1",
        periodKey: "2025-Q4",
        completedAt: day("2026-05-10"),
      },
      {
        reviewItemId: "r1",
        periodKey: "2026-Q1",
        completedAt: day("2026-08-10"),
      },
    ]);
    db.actionFindMany.mockResolvedValue([
      {
        id: "a1",
        meetingId: "m1",
        description: "Report on NPA recovery",
        dueDate: day("2026-11-01"),
        ownerId: OWNER,
      },
    ]);
    await remindTenant(T1, TODAY);
    const rows = sentRows().map((r) => [r.recipientId, r.type, r.href]);
    expect(rows).toEqual([
      [CAE, "board_review.overdue", "/governance/calendar#r1-2026-Q2"],
      [OWNER, "governance.action_overdue", "/governance/meetings/m1#action-a1"],
    ]);
  });
});

describe("processGovernanceReminders", () => {
  it("visits only tenants with the governance flag on and survives a failure", async () => {
    db.tenantFindMany.mockResolvedValue([
      { id: T1, name: "One" },
      { id: T2, name: "Two" },
    ]);
    db.isFeatureEnabled.mockImplementation(async (id: string) => id === T2);
    await processGovernanceReminders(TODAY);
    expect(db.userFindMany).toHaveBeenCalledTimes(1);

    db.isFeatureEnabled.mockResolvedValue(true);
    db.userFindMany.mockRejectedValueOnce(new Error("boom"));
    await expect(processGovernanceReminders(TODAY)).resolves.toBeUndefined();
  });
});
