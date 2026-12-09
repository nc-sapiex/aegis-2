import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));
// upload-intents.ts (real, so the intent binding itself is exercised) reads
// through @/lib/prisma rather than the data-access re-export.
vi.mock("@/lib/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn((s: { user: { id: string; tenantId: string } }) => ({
    kind: "user" as const,
    userId: s.user.id,
    tenantId: s.user.tenantId,
  })),
}));
vi.mock("@/data-access/access-guards", () => ({
  requireBranchAssignment: vi.fn(),
  requireTeamMembership: vi.fn(),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
  createInAppNotifications: vi.fn(),
}));
vi.mock("@/lib/s3", () => ({
  validateFileType: vi.fn(),
  generateRequisitionEvidenceS3Key: vi.fn(),
  generateUploadUrl: vi.fn(),
  generateDownloadUrl: vi.fn(),
  verifyUpload: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { respondToRequisitionItem } from "../respond-item";
import { reviewRequisitionItem } from "../review-item";
import {
  confirmRequisitionEvidenceUpload,
  getRequisitionEvidenceDownloadUrl,
  requestRequisitionEvidenceUpload,
} from "../evidence";
import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { prismaForTenant as libPrismaForTenant } from "@/lib/prisma";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import {
  requireBranchAssignment,
  requireTeamMembership,
} from "@/data-access/access-guards";
import {
  createInAppNotification,
  createInAppNotifications,
} from "@/data-access/in-app-notifications";
import {
  generateDownloadUrl,
  generateRequisitionEvidenceS3Key,
  generateUploadUrl,
  validateFileType,
  verifyUpload,
} from "@/lib/s3";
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
const ITEM_A = "62626262-6262-4262-8262-626262626262";
const EVIDENCE_A = "63636363-6363-4363-8363-636363636363";
const BRANCH_HEAD_C = "71717171-7171-4171-8171-717171717171";
const KEY = `${TENANT_A}/requisition-evidence/${ITEM_A}/server-chosen.pdf`;

const NOT_ASSIGNED = {
  ok: false as const,
  error: "You are not assigned to this branch.",
};

function signIn(roles: string[], userId = USER_A) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ userId, roles: roles as never }) as never,
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runTx(tx: any) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: unknown) => Promise<unknown>,
  ) => fn(tx)) as never);
}

/** The pre-transaction context read (loadItemContext). */
function contextRow(
  overrides: { status?: string; requisitionStatus?: string } = {},
) {
  return {
    id: ITEM_A,
    title: "Trial balance",
    status: overrides.status ?? "REQUESTED",
    requisition: {
      id: REQUISITION_A,
      status: overrides.requisitionStatus ?? "SENT",
      sentById: USER_B,
      engagementId: ENGAGEMENT_A,
      engagement: { branchId: BRANCH_A, branch: { name: "Kothrud" } },
    },
  };
}

/** prismaForTenant stand-in serving the context read and evidence reads. */
function contextDb(
  row: ReturnType<typeof contextRow> | null,
  extra: Record<string, unknown> = {},
) {
  const db = fakeDb({
    dataRequisitionItem: { findFirst: vi.fn().mockResolvedValue(row) },
    evidence: { count: vi.fn().mockResolvedValue(0) },
    uploadIntent: { create: vi.fn() },
    ...extra,
  });
  vi.mocked(prismaForTenant).mockReturnValue(db);
  vi.mocked(libPrismaForTenant).mockReturnValue(db);
}

/** The in-transaction re-read and conditional update. */
function itemTx(status: string, requisitionStatus = "SENT") {
  return {
    dataRequisitionItem: {
      findFirst: vi.fn().mockResolvedValue({
        id: ITEM_A,
        status,
        requisition: { status: requisitionStatus },
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: { findMany: vi.fn().mockResolvedValue([{ id: BRANCH_HEAD_C }]) },
  };
}

const NOT_ON_TEAM = {
  ok: false as const,
  error: "You are not on the audit team for this engagement.",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireBranchAssignment).mockResolvedValue({ ok: true });
  vi.mocked(requireTeamMembership).mockResolvedValue({ ok: true });
});

// ─── respondToRequisitionItem ──────────────────────────────────────────────

describe("respondToRequisitionItem", () => {
  it("refuses a role without requisition:respond (legacy AUDITEE)", async () => {
    signIn(["AUDITEE"]);
    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
    });
    expect(result).toEqual({
      success: false,
      error: "Only a Branch Head can answer a requisition.",
    });
  });

  it("refuses a branch head of another branch", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(requireBranchAssignment).mockResolvedValue(NOT_ASSIGNED);

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
    });

    expect(result).toEqual({
      success: false,
      ...{ error: NOT_ASSIGNED.error },
    });
    expect(requireBranchAssignment).toHaveBeenCalledWith(
      { userId: USER_A, tenantId: TENANT_A },
      BRANCH_A,
    );
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("hides a draft requisition's items from the branch", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow({ requisitionStatus: "DRAFT" }));

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
    });

    expect(result).toEqual({ success: false, error: "Item not found." });
  });

  it("requires a remark for Not available", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = itemTx("REQUESTED");
    runTx(tx);

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "NOT_AVAILABLE",
      remark: "  ",
    });

    expect(result).toEqual({
      success: false,
      error: "Say why the item is not available.",
    });
    expect(tx.dataRequisitionItem.updateMany).not.toHaveBeenCalled();
  });

  it("submits a returned item and tells the auditor who sent the requisition", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow({ status: "RETURNED" }));
    const tx = itemTx("RETURNED");
    runTx(tx);

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
      remark: "Signed copy attached.",
    });

    expect(result).toEqual({
      success: true,
      data: { itemId: ITEM_A, status: "SUBMITTED" },
    });
    expect(tx.dataRequisitionItem.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM_A, tenantId: TENANT_A, status: "RETURNED" },
      data: expect.objectContaining({
        status: "SUBMITTED",
        branchRemark: "Signed copy attached.",
        respondedById: USER_A,
      }),
    });
    expect(createInAppNotification).toHaveBeenCalledWith(tx, {
      tenantId: TENANT_A,
      recipientId: USER_B,
      type: "requisition.item_submitted",
      title: "Kothrud submitted: Trial balance",
      body: "Signed copy attached.",
      href: `/audit-execution/${ENGAGEMENT_A}/rbia/requisition`,
    });
  });

  it("refuses an item already submitted", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    runTx(itemTx("SUBMITTED"));

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
    });

    expect(result.success).toBe(false);
  });

  it("reports a lost race instead of overwriting", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = itemTx("REQUESTED");
    tx.dataRequisitionItem.updateMany.mockResolvedValue({ count: 0 });
    runTx(tx);

    const result = await respondToRequisitionItem({
      itemId: ITEM_A,
      status: "SUBMITTED",
    });

    expect(result.success).toBe(false);
    expect(createInAppNotification).not.toHaveBeenCalled();
  });
});

// ─── reviewRequisitionItem ─────────────────────────────────────────────────

describe("reviewRequisitionItem", () => {
  // Reviewers hold no assignment to the branch they review.
  beforeEach(() => {
    vi.mocked(requireBranchAssignment).mockResolvedValue(NOT_ASSIGNED);
  });

  it("refuses a lead auditor who is not on the engagement team", async () => {
    signIn(["LEAD_AUDITOR"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    vi.mocked(requireTeamMembership).mockResolvedValue(NOT_ON_TEAM);

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });

    expect(result).toEqual({ success: false, error: NOT_ON_TEAM.error });
    expect(requireTeamMembership).toHaveBeenCalledWith(
      { userId: USER_A, tenantId: TENANT_A },
      ENGAGEMENT_A,
    );
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("does not ask team membership of an audit manager", async () => {
    signIn(["AUDIT_MANAGER"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    runTx(itemTx("SUBMITTED"));

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });

    expect(result.success).toBe(true);
    expect(requireTeamMembership).not.toHaveBeenCalled();
  });

  it("refuses a reviewer assigned to the engagement's branch", async () => {
    signIn(["LEAD_AUDITOR", "BRANCH_HEAD"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    vi.mocked(requireBranchAssignment).mockResolvedValue({ ok: true });

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });

    expect(result).toEqual({
      success: false,
      error:
        "You are assigned to this branch, so you cannot review its requisition items.",
    });
    expect(requireBranchAssignment).toHaveBeenCalledWith(
      { userId: USER_A, tenantId: TENANT_A },
      BRANCH_A,
    );
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses the user who answered the item (re-read in the transaction)", async () => {
    signIn(["LEAD_AUDITOR"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    const tx = itemTx("SUBMITTED");
    tx.dataRequisitionItem.findFirst.mockResolvedValue({
      id: ITEM_A,
      status: "SUBMITTED",
      respondedById: USER_A,
      requisition: { status: "SENT" },
    });
    runTx(tx);

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });

    expect(result).toEqual({
      success: false,
      error:
        "You answered this item for the branch; a different user must review it.",
    });
    expect(tx.dataRequisitionItem.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a branch head", async () => {
    signIn(["BRANCH_HEAD"]);
    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });
    expect(result.success).toBe(false);
  });

  it("requires a remark to return an item", async () => {
    signIn(["LEAD_AUDITOR"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    const tx = itemTx("SUBMITTED");
    runTx(tx);

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "RETURNED",
    });

    expect(result).toEqual({
      success: false,
      error: "Say what the branch must correct before returning the item.",
    });
    expect(tx.dataRequisitionItem.updateMany).not.toHaveBeenCalled();
  });

  it("returns an item and tells the branch heads", async () => {
    signIn(["LEAD_AUDITOR"]);
    contextDb(contextRow({ status: "SUBMITTED" }));
    const tx = itemTx("SUBMITTED");
    runTx(tx);

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "RETURNED",
      remark: "Unsigned.",
    });

    expect(result.success).toBe(true);
    expect(tx.dataRequisitionItem.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM_A, tenantId: TENANT_A, status: "SUBMITTED" },
      data: expect.objectContaining({
        status: "RETURNED",
        reviewRemark: "Unsigned.",
        reviewedById: USER_A,
      }),
    });
    expect(createInAppNotifications).toHaveBeenCalledWith(tx, [
      expect.objectContaining({
        recipientId: BRANCH_HEAD_C,
        type: "requisition.item_returned",
        href: `/auditee/requisitions/${REQUISITION_A}`,
      }),
    ]);
  });

  it("does not notify the reviewer about their own action", async () => {
    signIn(["LEAD_AUDITOR", "BRANCH_HEAD"], BRANCH_HEAD_C);
    contextDb(contextRow({ status: "SUBMITTED" }));
    runTx(itemTx("SUBMITTED"));

    await reviewRequisitionItem({ itemId: ITEM_A, status: "ACCEPTED" });

    expect(createInAppNotifications).toHaveBeenCalledWith(
      expect.anything(),
      [],
    );
  });

  it("refuses to accept an item the branch has not submitted", async () => {
    signIn(["LEAD_AUDITOR"]);
    contextDb(contextRow());
    runTx(itemTx("REQUESTED"));

    const result = await reviewRequisitionItem({
      itemId: ITEM_A,
      status: "ACCEPTED",
    });

    expect(result.success).toBe(false);
  });
});

// ─── Evidence upload ───────────────────────────────────────────────────────

const REQUEST = {
  itemId: ITEM_A,
  fileHeader: "JVBERi0xLjQK",
  fileName: "trial-balance.pdf",
  fileSize: 2048,
};

describe("requestRequisitionEvidenceUpload", () => {
  beforeEach(() => {
    vi.mocked(validateFileType).mockResolvedValue({
      valid: true,
      mimeType: "application/pdf",
      extension: "pdf",
    });
    vi.mocked(generateRequisitionEvidenceS3Key).mockReturnValue(KEY);
    vi.mocked(generateUploadUrl).mockResolvedValue("https://store/put");
  });

  it("refuses a role without requisition:respond", async () => {
    signIn(["LEAD_AUDITOR"]);
    const result = await requestRequisitionEvidenceUpload(REQUEST);
    expect(result.success).toBe(false);
    expect(generateUploadUrl).not.toHaveBeenCalled();
  });

  it("refuses a branch head of another branch", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(requireBranchAssignment).mockResolvedValue(NOT_ASSIGNED);

    const result = await requestRequisitionEvidenceUpload(REQUEST);

    expect(result).toEqual({ success: false, error: NOT_ASSIGNED.error });
    expect(generateUploadUrl).not.toHaveBeenCalled();
  });

  it.each(["SUBMITTED", "ACCEPTED", "NOT_AVAILABLE"])(
    "refuses an item that is %s",
    async (status) => {
      signIn(["BRANCH_HEAD"]);
      contextDb(contextRow({ status }));

      const result = await requestRequisitionEvidenceUpload(REQUEST);

      expect(result.success).toBe(false);
      expect(generateUploadUrl).not.toHaveBeenCalled();
    },
  );

  it("issues a server-chosen key and records a REQUISITION_ITEM intent for the item", async () => {
    signIn(["BRANCH_HEAD"]);
    const create = vi.fn();
    contextDb(contextRow(), { uploadIntent: { create } });

    const result = await requestRequisitionEvidenceUpload(REQUEST);

    expect(result).toEqual({
      success: true,
      data: {
        presignedUrl: "https://store/put",
        s3Key: KEY,
        contentType: "application/pdf",
      },
    });
    expect(generateRequisitionEvidenceS3Key).toHaveBeenCalledWith(
      TENANT_A,
      ITEM_A,
      "pdf",
    );
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: TENANT_A,
        s3Key: KEY,
        purpose: "REQUISITION_ITEM",
        parentId: ITEM_A,
        contentType: "application/pdf",
        maxFileSize: 2048,
        createdById: USER_A,
      }),
    });
  });

  it("refuses a file type outside the allowed list", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(validateFileType).mockResolvedValue({
      valid: false,
      error: "File type application/zip is not allowed.",
    });

    const result = await requestRequisitionEvidenceUpload(REQUEST);

    expect(result).toEqual({
      success: false,
      error: "File type application/zip is not allowed.",
    });
  });
});

describe("confirmRequisitionEvidenceUpload", () => {
  const CONFIRM = { itemId: ITEM_A, s3Key: KEY, filename: "trial-balance.pdf" };

  function confirmTx(
    intent: Record<string, unknown> | null,
    itemStatus = "REQUESTED",
  ) {
    return {
      uploadIntent: {
        findFirst: vi.fn().mockResolvedValue(intent),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      dataRequisitionItem: {
        findFirst: vi.fn().mockResolvedValue({
          status: itemStatus,
          requisition: { status: "SENT" },
        }),
      },
      evidence: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue({ id: EVIDENCE_A }),
      },
    };
  }

  const INTENT = {
    id: "intent-1",
    contentType: "application/pdf",
    maxFileSize: 2048,
  };

  beforeEach(() => {
    vi.mocked(verifyUpload).mockResolvedValue({
      exists: true,
      contentLength: 1900,
      contentType: "application/pdf",
    });
  });

  it("binds the file to the item using storage's size and type", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = confirmTx(INTENT);
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result).toEqual({ success: true, data: { evidenceId: EVIDENCE_A } });
    expect(tx.uploadIntent.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          s3Key: KEY,
          tenantId: TENANT_A,
          purpose: "REQUISITION_ITEM",
          parentId: ITEM_A,
          consumedAt: null,
        }),
      }),
    );
    expect(tx.evidence.create).toHaveBeenCalledWith({
      data: {
        tenantId: TENANT_A,
        requisitionItemId: ITEM_A,
        filename: "trial-balance.pdf",
        s3Key: KEY,
        fileSize: 1900,
        contentType: "application/pdf",
        uploadedById: USER_A,
      },
      select: { id: true },
    });
  });

  it("refuses a key with no matching intent (not issued for this item)", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = confirmTx(null);
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result).toEqual({
      success: false,
      error: "This upload was not recognised. Please start the upload again.",
    });
    expect(tx.evidence.create).not.toHaveBeenCalled();
  });

  it("refuses an intent that was already consumed", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = confirmTx(INTENT);
    tx.uploadIntent.updateMany.mockResolvedValue({ count: 0 });
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result).toEqual({
      success: false,
      error: "This upload has already been recorded.",
    });
  });

  it("refuses when the stored type differs from the authorised one", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(verifyUpload).mockResolvedValue({
      exists: true,
      contentLength: 1900,
      contentType: "image/png",
    });
    const tx = confirmTx(INTENT);
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result.success).toBe(false);
    expect(tx.evidence.create).not.toHaveBeenCalled();
  });

  it("refuses when the stored file is larger than authorised", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(verifyUpload).mockResolvedValue({
      exists: true,
      contentLength: 9999,
      contentType: "application/pdf",
    });
    const tx = confirmTx(INTENT);
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result.success).toBe(false);
    expect(tx.evidence.create).not.toHaveBeenCalled();
  });

  it("refuses once the item has been answered in the meantime", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    const tx = confirmTx(INTENT, "SUBMITTED");
    runTx(tx);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result.success).toBe(false);
    expect(tx.evidence.create).not.toHaveBeenCalled();
  });

  it("refuses a branch head of another branch before touching storage", async () => {
    signIn(["BRANCH_HEAD"]);
    contextDb(contextRow());
    vi.mocked(requireBranchAssignment).mockResolvedValue(NOT_ASSIGNED);

    const result = await confirmRequisitionEvidenceUpload(CONFIRM);

    expect(result).toEqual({ success: false, error: NOT_ASSIGNED.error });
    expect(verifyUpload).not.toHaveBeenCalled();
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});

describe("getRequisitionEvidenceDownloadUrl", () => {
  function evidenceDb(status = "SENT") {
    vi.mocked(prismaForTenant).mockReturnValue(
      fakeDb({
        evidence: {
          findFirst: vi.fn().mockResolvedValue({
            s3Key: KEY,
            requisitionItem: {
              requisition: {
                status,
                engagementId: ENGAGEMENT_A,
                engagement: { branchId: BRANCH_A },
              },
            },
          }),
        },
      }),
    );
  }

  beforeEach(() => {
    vi.mocked(generateDownloadUrl).mockResolvedValue("https://store/get");
  });

  it("lets a member of the engagement team download", async () => {
    signIn(["LEAD_AUDITOR"]);
    evidenceDb();

    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });

    expect(result).toEqual({
      success: true,
      data: { downloadUrl: "https://store/get" },
    });
    expect(requireTeamMembership).toHaveBeenCalledWith(
      { userId: USER_A, tenantId: TENANT_A },
      ENGAGEMENT_A,
    );
  });

  it("refuses a team role who is not on the engagement team", async () => {
    signIn(["FIELD_AUDITOR"]);
    evidenceDb();
    vi.mocked(requireTeamMembership).mockResolvedValue(NOT_ON_TEAM);

    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });

    expect(result).toEqual({ success: false, error: "File not found." });
    expect(generateDownloadUrl).not.toHaveBeenCalled();
  });

  it("lets the CAE download without a team or branch check", async () => {
    signIn(["CAE"]);
    evidenceDb();

    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });

    expect(result.success).toBe(true);
    expect(requireTeamMembership).not.toHaveBeenCalled();
    expect(requireBranchAssignment).not.toHaveBeenCalled();
  });

  it("refuses a branch head while the requisition is a draft", async () => {
    signIn(["BRANCH_HEAD"]);
    evidenceDb("DRAFT");

    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });

    expect(result).toEqual({ success: false, error: "File not found." });
  });

  it("refuses a branch head of another branch", async () => {
    signIn(["BRANCH_HEAD"]);
    evidenceDb();
    vi.mocked(requireBranchAssignment).mockResolvedValue(NOT_ASSIGNED);

    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });

    expect(result).toEqual({ success: false, error: "File not found." });
    expect(generateDownloadUrl).not.toHaveBeenCalled();
  });

  it("refuses a role with no requisition access", async () => {
    signIn(["AUDITEE"]);
    const result = await getRequisitionEvidenceDownloadUrl({
      evidenceId: EVIDENCE_A,
    });
    expect(result).toEqual({ success: false, error: "Not authorized." });
  });
});
