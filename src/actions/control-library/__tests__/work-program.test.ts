import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({
  isFeatureEnabled: vi.fn(),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
}));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn((s: { user: { id: string; tenantId: string } }) => ({
    kind: "user" as const,
    userId: s.user.id,
    tenantId: s.user.tenantId,
  })),
}));

import {
  generateWorkProgram,
  raiseObservationFromWorkProgramItem,
  updateWorkProgramItem,
} from "../work-program";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import {
  ENGAGEMENT_A,
  TENANT_A,
  USER_A,
  USER_B,
  fakeDb,
  fakeSession,
} from "@/test/factories";

const ITEM = "51515151-5151-4515-8515-515151515151";
const MODULE = "61616161-6161-4616-8616-616161616161";

let tx: ReturnType<typeof fakeDb>;

function useTx(models: Record<string, unknown>) {
  tx = fakeDb({
    auditEngagement: {
      findFirst: vi.fn().mockResolvedValue({
        id: ENGAGEMENT_A,
        status: "IN_PROGRESS",
        branchId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        auditAreaId: null,
        auditNumber: "RBIA/1",
        branch: { type: "Branch", name: "Pune" },
      }),
    },
    auditTeamMember: { findFirst: vi.fn().mockResolvedValue({ id: "m" }) },
    ...models,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: unknown) => unknown,
  ) => fn(tx)) as never);
});

function session(roles: string[]) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles: roles as never }) as never,
  );
}

describe("generateWorkProgram", () => {
  it("refuses when the module flag is off, before any write", async () => {
    session(["LEAD_AUDITOR"]);
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const res = await generateWorkProgram({ engagementId: ENGAGEMENT_A });
    expect(res.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses a field auditor, who executes but does not plan", async () => {
    session(["FIELD_AUDITOR"]);
    const res = await generateWorkProgram({ engagementId: ENGAGEMENT_A });
    expect(res.success).toBe(false);
  });

  it("creates only procedures not already in the program, tenant-scoped", async () => {
    session(["LEAD_AUDITOR"]);
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    useTx({
      controlLibrary: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "c1",
            processArea: "CASH_OPS",
            isActive: true,
            isKeyControl: false,
            auditAreaId: null,
            branchTypes: [],
            testProcedures: [
              { id: "p1", isActive: true },
              { id: "p2", isActive: true },
            ],
          },
        ]),
      },
      workProgramItem: {
        findMany: vi.fn().mockResolvedValue([{ testProcedureId: "p1" }]),
        createMany,
      },
    });

    const res = await generateWorkProgram({ engagementId: ENGAGEMENT_A });

    expect(res).toEqual({
      success: true,
      data: { created: 1, controls: 1, mandatoryKeyControls: 0 },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          tenantId: TENANT_A,
          engagementId: ENGAGEMENT_A,
          testProcedureId: "p2",
          status: "PENDING",
        },
      ],
      skipDuplicates: true,
    });
  });

  it("refuses a closed engagement", async () => {
    session(["LEAD_AUDITOR"]);
    useTx({});
    tx.auditEngagement.findFirst.mockResolvedValue({
      id: ENGAGEMENT_A,
      status: "COMPLETED",
      branch: null,
    });
    const res = await generateWorkProgram({ engagementId: ENGAGEMENT_A });
    expect(res.success).toBe(false);
  });
});

describe("updateWorkProgramItem", () => {
  const existing = {
    id: ITEM,
    engagementId: ENGAGEMENT_A,
    assignedToId: null,
    completedAt: null,
    raisedObservationId: null,
    testProcedure: {
      name: "Vouch cash book",
      controlId: "c1",
      control: { controlCode: "CASH-CTL-001" },
    },
  };

  it("rejects an ineffective conclusion without a finding (pure rule)", async () => {
    session(["FIELD_AUDITOR"]);
    const res = await updateWorkProgramItem({
      itemId: ITEM,
      assignedToId: null,
      status: "COMPLETED",
      result: "INEFFECTIVE",
      findings: null,
      workpaperRef: "WP-1",
      actualSampleSize: 10,
    });
    expect(res.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("stops a field auditor reassigning work", async () => {
    session(["FIELD_AUDITOR"]);
    useTx({
      workProgramItem: { findFirst: vi.fn().mockResolvedValue(existing) },
    });
    const res = await updateWorkProgramItem({
      itemId: ITEM,
      assignedToId: USER_B,
      status: "IN_PROGRESS",
      result: null,
      findings: null,
      workpaperRef: null,
      actualSampleSize: null,
    });
    expect(res).toEqual({
      success: false,
      error: "Only the lead auditor or audit manager can reassign work.",
    });
  });

  it("notifies a new assignee in the same transaction", async () => {
    session(["LEAD_AUDITOR"]);
    const update = vi
      .fn()
      .mockResolvedValue({ id: ITEM, status: "PENDING", result: null });
    useTx({
      workProgramItem: {
        findFirst: vi.fn().mockResolvedValue(existing),
        update,
      },
    });
    const res = await updateWorkProgramItem({
      itemId: ITEM,
      assignedToId: USER_B,
      status: "PENDING",
      result: null,
      findings: null,
      workpaperRef: null,
      actualSampleSize: null,
    });
    expect(res.success).toBe(true);
    expect(createInAppNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId: TENANT_A,
        recipientId: USER_B,
        type: "work_program.assigned",
      }),
    );
  });
});

describe("raiseObservationFromWorkProgramItem", () => {
  const input = {
    itemId: ITEM,
    moduleId: MODULE,
    severity: "HIGH" as const,
    pertainsTo: "OPERATIONS" as const,
    title: "Cash book not vouched daily",
    recommendation: "Enforce daily vouching by the second officer.",
  };

  it("creates a DRAFT observation, a timeline row and links the item", async () => {
    session(["LEAD_AUDITOR"]);
    const observationCreate = vi.fn().mockResolvedValue({ id: "obs-1" });
    const timelineCreate = vi.fn().mockResolvedValue({});
    const itemUpdate = vi.fn().mockResolvedValue({});
    useTx({
      workProgramItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: ITEM,
          engagementId: ENGAGEMENT_A,
          assignedToId: USER_A,
          status: "COMPLETED",
          result: "INEFFECTIVE",
          findings: "4 of 20 days unsigned",
          workpaperRef: "https://dms/wp/1",
          raisedObservationId: null,
          testProcedure: {
            name: "Vouch cash book",
            control: {
              controlCode: "CASH-CTL-001",
              controlObjective: "Cash is verified daily",
            },
          },
        }),
        update: itemUpdate,
      },
      auditModule: { findFirst: vi.fn().mockResolvedValue({ id: MODULE }) },
      observation: { create: observationCreate },
      observationTimeline: { create: timelineCreate },
    });

    const res = await raiseObservationFromWorkProgramItem(input);

    expect(res).toEqual({ success: true, data: { observationId: "obs-1" } });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "observation.created",
      expect.any(Function),
    );
    const data = observationCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT_A,
      status: "DRAFT",
      engagementId: ENGAGEMENT_A,
      moduleId: MODULE,
      createdById: USER_A,
    });
    expect(data.description).toContain("4 of 20 days unsigned");
    expect(timelineCreate).toHaveBeenCalled();
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: ITEM },
      data: { raisedObservationId: "obs-1" },
    });
  });

  it("refuses a second observation from the same item", async () => {
    session(["LEAD_AUDITOR"]);
    useTx({
      workProgramItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: ITEM,
          engagementId: ENGAGEMENT_A,
          status: "COMPLETED",
          result: "INEFFECTIVE",
          raisedObservationId: "obs-1",
          testProcedure: { name: "x", control: { controlCode: "C" } },
        }),
      },
    });
    const res = await raiseObservationFromWorkProgramItem(input);
    expect(res).toEqual({
      success: false,
      error: "An observation was already raised from this test.",
    });
  });

  it("refuses a role without observation:create", async () => {
    session(["AUDIT_MANAGER"]);
    const res = await raiseObservationFromWorkProgramItem(input);
    expect(res.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});
