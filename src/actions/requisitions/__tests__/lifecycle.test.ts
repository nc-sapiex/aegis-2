import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn((s: { user: { id: string; tenantId: string } }) => ({
    kind: "user" as const,
    userId: s.user.id,
    tenantId: s.user.tenantId,
  })),
}));
vi.mock("@/data-access/access-guards", () => ({
  requireTeamMembership: vi.fn(),
  requireBranchAssignment: vi.fn(),
}));
vi.mock("@/data-access/notifications", () => ({
  createNotification: vi.fn(),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
  createInAppNotifications: vi.fn(),
}));
vi.mock("@/data-access/requisitions", () => ({
  getBranchHeadRecipients: vi.fn(),
  getRequisitionTemplate: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { createRequisitionFromTemplate } from "../create-from-template";
import { addRequisitionItem, updateRequisitionDraft } from "../update-items";
import { sendRequisition } from "../send";
import { closeRequisition } from "../close";
import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { requireTeamMembership } from "@/data-access/access-guards";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createNotification } from "@/data-access/notifications";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import {
  getBranchHeadRecipients,
  getRequisitionTemplate,
} from "@/data-access/requisitions";
import {
  BRANCH_A,
  ENGAGEMENT_A,
  TENANT_A,
  USER_A,
  USER_B,
  fakeDb,
  fakeSession,
} from "@/test/factories";

const REQUISITION_A = "61616161-6161-4161-8161-616161616161";
const BRANCH_HEAD_C = "71717171-7171-4171-8171-717171717171";

/** A date comfortably in the future, as the form sends it. */
const FUTURE = `${new Date().getFullYear() + 1}-01-15`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runTx(tx: any) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: unknown) => Promise<unknown>,
  ) => fn(tx)) as never);
}

function signIn(roles: string[], userId = USER_A) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ userId, roles: roles as never }) as never,
  );
}

const NOT_ON_TEAM = {
  ok: false as const,
  error: "You are not on the audit team for this engagement.",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTeamMembership).mockResolvedValue({ ok: true });
  // loadRequisitionContext: the pre-transaction read the scope guard needs.
  vi.mocked(prismaForTenant).mockReturnValue(
    fakeDb({
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status: "DRAFT",
          engagementId: ENGAGEMENT_A,
          engagement: { branchId: BRANCH_A, branch: { name: "Kothrud" } },
        }),
      },
    }),
  );
});

// ─── Engagement scope ──────────────────────────────────────────────────────

describe("engagement scope for requisition:manage", () => {
  const calls: [string, () => Promise<{ success: boolean }>][] = [
    [
      "createRequisitionFromTemplate",
      () =>
        createRequisitionFromTemplate({
          engagementId: ENGAGEMENT_A,
          dueDate: FUTURE,
        }),
    ],
    [
      "updateRequisitionDraft",
      () =>
        updateRequisitionDraft({
          requisitionId: REQUISITION_A,
          dueDate: FUTURE,
          items: [{ title: "A" }],
        }),
    ],
    [
      "addRequisitionItem",
      () =>
        addRequisitionItem({
          requisitionId: REQUISITION_A,
          item: { title: "A" },
        }),
    ],
    [
      "sendRequisition",
      () => sendRequisition({ requisitionId: REQUISITION_A }),
    ],
    [
      "closeRequisition",
      () => closeRequisition({ requisitionId: REQUISITION_A }),
    ],
  ];

  it.each(calls)(
    "%s refuses a lead auditor who is not on the engagement team",
    async (_name, call) => {
      signIn(["LEAD_AUDITOR"]);
      vi.mocked(requireTeamMembership).mockResolvedValue(NOT_ON_TEAM);

      const result = await call();

      expect(result).toEqual({ success: false, error: NOT_ON_TEAM.error });
      expect(requireTeamMembership).toHaveBeenCalledWith(
        { userId: USER_A, tenantId: TENANT_A },
        ENGAGEMENT_A,
      );
      expect(withAuditedMutation).not.toHaveBeenCalled();
    },
  );

  it.each(["CAE", "AUDIT_MANAGER"])(
    "does not ask team membership of %s",
    async (role) => {
      signIn([role]);
      vi.mocked(requireTeamMembership).mockResolvedValue(NOT_ON_TEAM);
      runTx({
        dataRequisition: {
          findFirst: vi.fn().mockResolvedValue({
            id: REQUISITION_A,
            status: "SENT",
            engagementId: ENGAGEMENT_A,
            items: [{ status: "ACCEPTED" }],
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      });

      const result = await closeRequisition({ requisitionId: REQUISITION_A });

      expect(result.success).toBe(true);
      expect(requireTeamMembership).not.toHaveBeenCalled();
    },
  );
});

// ─── createRequisitionFromTemplate ─────────────────────────────────────────

describe("createRequisitionFromTemplate", () => {
  function createTx(overrides: {
    engagement?: Record<string, unknown> | null;
    existing?: Record<string, unknown> | null;
  }) {
    return {
      auditEngagement: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            overrides.engagement === undefined
              ? { id: ENGAGEMENT_A, status: "PLANNED", branchId: BRANCH_A }
              : overrides.engagement,
          ),
      },
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue(overrides.existing ?? null),
        create: vi.fn().mockResolvedValue({ id: REQUISITION_A }),
      },
      dataRequisitionItem: { createMany: vi.fn() },
    };
  }

  beforeEach(() => {
    vi.mocked(getRequisitionTemplate).mockResolvedValue([
      { title: "Trial balance", description: "Signed" },
      { title: "Cash book", description: "" },
    ]);
  });

  it("refuses a user without requisition:manage", async () => {
    signIn(["FIELD_AUDITOR"]);
    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: FUTURE,
    });
    expect(result).toEqual({
      success: false,
      error: "You do not have permission to manage requisitions.",
    });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("creates a draft with the template items in order", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = createTx({});
    runTx(tx);

    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: FUTURE,
    });

    expect(result).toEqual({
      success: true,
      data: { requisitionId: REQUISITION_A, itemCount: 2 },
    });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "requisition.created",
      expect.any(Function),
    );
    expect(tx.dataRequisition.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: TENANT_A,
          engagementId: ENGAGEMENT_A,
          createdById: USER_A,
        }),
      }),
    );
    expect(tx.dataRequisitionItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ sortOrder: 1, title: "Trial balance" }),
        expect.objectContaining({
          sortOrder: 2,
          title: "Cash book",
          description: null,
        }),
      ],
    });
  });

  it("refuses an engagement that already has a requisition", async () => {
    signIn(["AUDIT_MANAGER"]);
    const tx = createTx({ existing: { id: REQUISITION_A } });
    runTx(tx);

    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: FUTURE,
    });

    expect(result).toEqual({
      success: false,
      error: "This engagement already has a requisition.",
    });
    expect(tx.dataRequisition.create).not.toHaveBeenCalled();
  });

  it("refuses an engagement with no branch", async () => {
    signIn(["CAE"]);
    runTx(
      createTx({
        engagement: { id: ENGAGEMENT_A, status: "PLANNED", branchId: null },
      }),
    );

    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: FUTURE,
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toMatch(/not linked to a branch/);
  });

  it("refuses an engagement already in fieldwork", async () => {
    signIn(["CAE"]);
    runTx(
      createTx({
        engagement: {
          id: ENGAGEMENT_A,
          status: "IN_PROGRESS",
          branchId: BRANCH_A,
        },
      }),
    );

    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: FUTURE,
    });

    expect(result.success).toBe(false);
  });

  it("refuses a due date in the past", async () => {
    signIn(["CAE"]);
    const result = await createRequisitionFromTemplate({
      engagementId: ENGAGEMENT_A,
      dueDate: "2020-01-01",
    });
    expect(result).toEqual({
      success: false,
      error: "The due date has already passed.",
    });
  });
});

// ─── updateRequisitionDraft / addRequisitionItem ───────────────────────────

describe("updateRequisitionDraft", () => {
  it("refuses to edit a sent requisition", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = {
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status: "SENT",
          engagementId: ENGAGEMENT_A,
        }),
        updateMany: vi.fn(),
      },
      dataRequisitionItem: { deleteMany: vi.fn(), createMany: vi.fn() },
    };
    runTx(tx);

    const result = await updateRequisitionDraft({
      requisitionId: REQUISITION_A,
      dueDate: FUTURE,
      items: [{ title: "Trial balance" }],
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toMatch(/cannot be edited/);
    expect(tx.dataRequisitionItem.deleteMany).not.toHaveBeenCalled();
  });

  it("replaces a draft's items in the order given", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = {
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status: "DRAFT",
          engagementId: ENGAGEMENT_A,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      dataRequisitionItem: { deleteMany: vi.fn(), createMany: vi.fn() },
    };
    runTx(tx);

    const result = await updateRequisitionDraft({
      requisitionId: REQUISITION_A,
      dueDate: FUTURE,
      items: [{ title: "B" }, { title: "A", description: "first" }],
    });

    expect(result).toEqual({ success: true, data: { itemCount: 2 } });
    expect(tx.dataRequisition.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: REQUISITION_A, tenantId: TENANT_A, status: "DRAFT" },
      }),
    );
    expect(tx.dataRequisitionItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ sortOrder: 1, title: "B" }),
        expect.objectContaining({
          sortOrder: 2,
          title: "A",
          description: "first",
        }),
      ],
    });
  });
});

describe("addRequisitionItem", () => {
  function addTx(status: string) {
    return {
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status,
          engagementId: ENGAGEMENT_A,
          engagement: { branchId: BRANCH_A, branch: { name: "Kothrud" } },
        }),
      },
      dataRequisitionItem: {
        aggregate: vi.fn().mockResolvedValue({ _max: { sortOrder: 15 } }),
        create: vi.fn().mockResolvedValue({ id: "item-new" }),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([{ id: BRANCH_HEAD_C }]),
      },
    };
  }

  it("appends after send and tells the branch heads", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = addTx("SENT");
    runTx(tx);

    const result = await addRequisitionItem({
      requisitionId: REQUISITION_A,
      item: { title: "Gold loan register" },
    });

    expect(result).toEqual({ success: true, data: { itemId: "item-new" } });
    expect(tx.dataRequisitionItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sortOrder: 16 }),
      }),
    );
    expect(createInAppNotifications).toHaveBeenCalledWith(tx, [
      expect.objectContaining({
        recipientId: BRANCH_HEAD_C,
        type: "requisition.item_added",
        href: `/auditee/requisitions/${REQUISITION_A}`,
      }),
    ]);
  });

  it("does not notify anyone while the requisition is a draft", async () => {
    signIn(["LEAD_AUDITOR"]);
    runTx(addTx("DRAFT"));

    const result = await addRequisitionItem({
      requisitionId: REQUISITION_A,
      item: { title: "Gold loan register" },
    });

    expect(result.success).toBe(true);
    expect(createInAppNotifications).not.toHaveBeenCalled();
  });

  it("refuses a closed requisition", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = addTx("CLOSED");
    runTx(tx);

    const result = await addRequisitionItem({
      requisitionId: REQUISITION_A,
      item: { title: "Gold loan register" },
    });

    expect(result).toEqual({
      success: false,
      error: "This requisition is closed.",
    });
    expect(tx.dataRequisitionItem.create).not.toHaveBeenCalled();
  });
});

// ─── sendRequisition ───────────────────────────────────────────────────────

describe("sendRequisition", () => {
  function sendTx(overrides: { status?: string; itemCount?: number } = {}) {
    return {
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status: overrides.status ?? "DRAFT",
          dueDate: new Date(`${FUTURE}T00:00:00.000Z`),
          engagementId: ENGAGEMENT_A,
          engagement: {
            status: "TEAM_ASSIGNED",
            branchId: BRANCH_A,
            branch: { name: "Kothrud" },
          },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      dataRequisitionItem: {
        count: vi.fn().mockResolvedValue(overrides.itemCount ?? 15),
      },
    };
  }

  it("refuses a branch head", async () => {
    signIn(["BRANCH_HEAD"]);
    const result = await sendRequisition({ requisitionId: REQUISITION_A });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("marks the requisition sent and queues one REQUISITION_SENT per branch head", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = sendTx();
    runTx(tx);
    vi.mocked(getBranchHeadRecipients).mockResolvedValue([
      { id: BRANCH_HEAD_C, name: "C" },
      { id: USER_B, name: "B" },
    ]);

    const result = await sendRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({ success: true, data: { notified: 2 } });
    expect(tx.dataRequisition.updateMany).toHaveBeenCalledWith({
      where: { id: REQUISITION_A, tenantId: TENANT_A, status: "DRAFT" },
      data: expect.objectContaining({ status: "SENT", sentById: USER_A }),
    });
    expect(getBranchHeadRecipients).toHaveBeenCalledWith(
      expect.anything(),
      BRANCH_A,
    );
    expect(createNotification).toHaveBeenCalledTimes(2);
    expect(createNotification).toHaveBeenCalledWith(expect.anything(), {
      recipientId: BRANCH_HEAD_C,
      type: "REQUISITION_SENT",
      payload: expect.objectContaining({
        requisitionId: REQUISITION_A,
        engagementId: ENGAGEMENT_A,
        branchName: "Kothrud",
        dueDate: expect.any(String),
      }),
    });
    // The bell row for REQUISITION_SENT is createNotification's job.
    expect(createInAppNotifications).not.toHaveBeenCalled();
  });

  it("still reports success when a notification fails to queue", async () => {
    signIn(["LEAD_AUDITOR"]);
    runTx(sendTx());
    vi.mocked(getBranchHeadRecipients).mockResolvedValue([
      { id: BRANCH_HEAD_C, name: "C" },
    ]);
    vi.mocked(createNotification).mockRejectedValue(new Error("queue down"));

    const result = await sendRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({ success: true, data: { notified: 0 } });
  });

  it("refuses an empty draft and notifies no one", async () => {
    signIn(["LEAD_AUDITOR"]);
    const tx = sendTx({ itemCount: 0 });
    runTx(tx);

    const result = await sendRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({
      success: false,
      error: "Add at least one item before sending.",
    });
    expect(tx.dataRequisition.updateMany).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it("refuses a requisition already sent", async () => {
    signIn(["LEAD_AUDITOR"]);
    runTx(sendTx({ status: "SENT" }));

    const result = await sendRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({
      success: false,
      error: "This requisition has already been sent.",
    });
  });
});

// ─── closeRequisition ──────────────────────────────────────────────────────

describe("closeRequisition", () => {
  function closeTx(statuses: string[]) {
    return {
      dataRequisition: {
        findFirst: vi.fn().mockResolvedValue({
          id: REQUISITION_A,
          status: "SENT",
          engagementId: ENGAGEMENT_A,
          items: statuses.map((status) => ({ status })),
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
  }

  it("refuses while an item is outstanding", async () => {
    signIn(["AUDIT_MANAGER"]);
    const tx = closeTx(["ACCEPTED", "SUBMITTED"]);
    runTx(tx);

    const result = await closeRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({
      success: false,
      error: "1 item is not yet accepted or marked not available.",
    });
    expect(tx.dataRequisition.updateMany).not.toHaveBeenCalled();
  });

  it("closes once every item is accepted or not available", async () => {
    signIn(["AUDIT_MANAGER"]);
    const tx = closeTx(["ACCEPTED", "NOT_AVAILABLE"]);
    runTx(tx);

    const result = await closeRequisition({ requisitionId: REQUISITION_A });

    expect(result).toEqual({
      success: true,
      data: { requisitionId: REQUISITION_A },
    });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "requisition.closed",
      expect.any(Function),
    );
  });
});
