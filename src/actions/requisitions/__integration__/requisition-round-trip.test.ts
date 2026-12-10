import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTenantClient } from "@/lib/tenant-client";
import { prisma } from "@/lib/prisma";
import {
  addTeamMember,
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
  type AuthSessionLike,
} from "../../../../tests/integration/harness";

/**
 * Pre-audit data requisition, end to end against a real database with RLS
 * and the audit triggers attached (spec §2):
 *
 *   lead auditor starts from template → sends → the branch's Branch Head
 *   attaches a file and answers every item → auditor accepts → closes.
 *
 * Plus: a Branch Head of another branch is refused, and neither table leaks
 * across tenants.
 *
 * The object store is stubbed (no store in the integration environment);
 * everything else — upload intents, Evidence, triggers, RLS — is real.
 */

const STORED_SIZE = 2048;

function mockS3(tenantId: string) {
  vi.doMock("@/lib/s3", () => ({
    validateFileType: vi.fn(async () => ({
      valid: true,
      mimeType: "application/pdf",
      extension: "pdf",
    })),
    generateRequisitionEvidenceS3Key: vi.fn(
      (_tenant: string, itemId: string) =>
        `${tenantId}/requisition-evidence/${itemId}/${crypto.randomUUID()}.pdf`,
    ),
    generateS3Key: vi.fn(),
    generateUploadUrl: vi.fn(async () => "https://store.test/put"),
    generateDownloadUrl: vi.fn(async () => "https://store.test/get"),
    verifyUpload: vi.fn(async () => ({
      exists: true,
      contentLength: STORED_SIZE,
      contentType: "application/pdf",
    })),
  }));
}

/** Fresh module graph signed in as `session`. */
async function as(session: AuthSessionLike) {
  vi.resetModules();
  mockSessionModule(session);
  mockS3(session.user.tenantId);
  return {
    create: await import("../create-from-template"),
    send: await import("../send"),
    respond: await import("../respond-item"),
    review: await import("../review-item"),
    close: await import("../close"),
    evidence: await import("../evidence"),
  };
}

const FUTURE = `${new Date().getFullYear() + 1}-01-15`;

let tenantA: string;
let tenantB: string;
let engagementId: string;
let lead: AuthSessionLike;
let branchHead: AuthSessionLike;
let otherBranchHead: AuthSessionLike;

beforeAll(async () => {
  await resetDatabase();
  tenantA = (await createTenant("Requisition Bank")).id;
  tenantB = (await createTenant("Other Bank")).id;

  const leadUser = await createUser(tenantA, ["LEAD_AUDITOR"]);
  const bhUser = await createUser(tenantA, ["BRANCH_HEAD"]);
  const otherBhUser = await createUser(tenantA, ["BRANCH_HEAD"]);

  await withFixtures(async () => {
    const branch = await integrationOwner.branch.create({
      data: {
        tenantId: tenantA,
        name: "Kothrud Branch",
        code: "BR-101",
        city: "Pune",
        state: "MH",
      },
      select: { id: true },
    });
    const otherBranch = await integrationOwner.branch.create({
      data: {
        tenantId: tenantA,
        name: "Aundh Branch",
        code: "BR-102",
        city: "Pune",
        state: "MH",
      },
      select: { id: true },
    });
    const plan = await integrationOwner.auditPlan.create({
      data: { tenantId: tenantA, year: 2026, quarter: "Q1_APR_JUN" },
      select: { id: true },
    });
    const engagement = await integrationOwner.auditEngagement.create({
      data: {
        tenantId: tenantA,
        auditPlanId: plan.id,
        branchId: branch.id,
        status: "PLANNED",
        auditNumber: "RBIA/2026-27/BR-101/V1",
      },
      select: { id: true },
    });
    engagementId = engagement.id;

    await integrationOwner.userBranchAssignment.create({
      data: { tenantId: tenantA, userId: bhUser.id, branchId: branch.id },
    });
    await integrationOwner.userBranchAssignment.create({
      data: {
        tenantId: tenantA,
        userId: otherBhUser.id,
        branchId: otherBranch.id,
      },
    });
  });
  await addTeamMember(tenantA, engagementId, leadUser.id, "LEAD_AUDITOR");

  lead = fakeSession({
    id: leadUser.id,
    tenantId: tenantA,
    roles: ["LEAD_AUDITOR"],
  });
  branchHead = fakeSession({
    id: bhUser.id,
    tenantId: tenantA,
    roles: ["BRANCH_HEAD"],
  });
  otherBranchHead = fakeSession({
    id: otherBhUser.id,
    tenantId: tenantA,
    roles: ["BRANCH_HEAD"],
  });
});

afterAll(async () => {
  await integrationOwner.$disconnect();
});

describe("requisition round trip", () => {
  let requisitionId: string;
  let itemIds: string[];

  it("lead auditor starts a draft from the standard template", async () => {
    const { create } = await as(lead);
    const result = await create.createRequisitionFromTemplate({
      engagementId,
      dueDate: FUTURE,
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    requisitionId = result.data.requisitionId;
    expect(result.data.itemCount).toBeGreaterThanOrEqual(10);

    const items = await integrationOwner.dataRequisitionItem.findMany({
      where: { requisitionId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, status: true },
    });
    itemIds = items.map((i) => i.id);
    expect(items.every((i) => i.status === "REQUESTED")).toBe(true);

    const audit = await integrationOwner.auditLog.count({
      where: { tenantId: tenantA, actionType: "requisition.created" },
    });
    expect(audit).toBeGreaterThan(0);
  });

  it("the branch cannot see or answer a draft", async () => {
    const { respond } = await as(branchHead);
    const result = await respond.respondToRequisitionItem({
      itemId: itemIds[0],
      status: "SUBMITTED",
    });
    expect(result).toEqual({ success: false, error: "Item not found." });
  });

  it("sending marks it SENT and queues REQUISITION_SENT for the branch's head only", async () => {
    const { send } = await as(lead);
    const result = await send.sendRequisition({ requisitionId });
    expect(result).toEqual({ success: true, data: { notified: 1 } });

    const requisition =
      await integrationOwner.dataRequisition.findUniqueOrThrow({
        where: { id: requisitionId },
      });
    expect(requisition.status).toBe("SENT");
    expect(requisition.sentById).toBe(lead.user.id);

    const queued = await integrationOwner.notificationQueue.findMany({
      where: { tenantId: tenantA, type: "REQUISITION_SENT" },
      select: { recipientId: true },
    });
    expect(queued.map((q) => q.recipientId)).toEqual([branchHead.user.id]);
  });

  it("a Branch Head of another branch is refused", async () => {
    const { respond, evidence } = await as(otherBranchHead);
    const answer = await respond.respondToRequisitionItem({
      itemId: itemIds[0],
      status: "SUBMITTED",
    });
    expect(answer).toEqual({
      success: false,
      error: "You are not assigned to this branch.",
    });

    const upload = await evidence.requestRequisitionEvidenceUpload({
      itemId: itemIds[0],
      fileHeader: "JVBERi0xLjQK",
      fileName: "tb.pdf",
      fileSize: STORED_SIZE,
    });
    expect(upload.success).toBe(false);

    const item = await integrationOwner.dataRequisitionItem.findUniqueOrThrow({
      where: { id: itemIds[0] },
    });
    expect(item.status).toBe("REQUESTED");
  });

  it("the branch attaches a file through an upload intent and submits", async () => {
    const { evidence, respond } = await as(branchHead);
    const requested = await evidence.requestRequisitionEvidenceUpload({
      itemId: itemIds[0],
      fileHeader: "JVBERi0xLjQK",
      fileName: "trial-balance.pdf",
      fileSize: STORED_SIZE,
    });
    expect(requested.success).toBe(true);
    if (!requested.success) return;

    const intent = await integrationOwner.uploadIntent.findUniqueOrThrow({
      where: { s3Key: requested.data.s3Key },
    });
    expect(intent).toMatchObject({
      tenantId: tenantA,
      purpose: "REQUISITION_ITEM",
      parentId: itemIds[0],
      consumedAt: null,
    });

    const confirmed = await evidence.confirmRequisitionEvidenceUpload({
      itemId: itemIds[0],
      s3Key: requested.data.s3Key,
      filename: "trial-balance.pdf",
    });
    expect(confirmed.success).toBe(true);
    if (!confirmed.success) return;

    const row = await integrationOwner.evidence.findUniqueOrThrow({
      where: { id: confirmed.data.evidenceId },
    });
    expect(row).toMatchObject({
      tenantId: tenantA,
      requisitionItemId: itemIds[0],
      observationId: null,
      actionPointId: null,
      fileSize: STORED_SIZE,
      contentType: "application/pdf",
      uploadedById: branchHead.user.id,
    });

    // The same intent cannot bind a second record.
    const replay = await evidence.confirmRequisitionEvidenceUpload({
      itemId: itemIds[0],
      s3Key: requested.data.s3Key,
      filename: "again.pdf",
    });
    expect(replay.success).toBe(false);

    const submitted = await respond.respondToRequisitionItem({
      itemId: itemIds[0],
      status: "SUBMITTED",
    });
    expect(submitted.success).toBe(true);

    const bell = await integrationOwner.inAppNotification.count({
      where: {
        tenantId: tenantA,
        recipientId: lead.user.id,
        type: "requisition.item_submitted",
      },
    });
    expect(bell).toBe(1);
  });

  it("the branch marks every other item not available", async () => {
    const { respond } = await as(branchHead);
    const missingRemark = await respond.respondToRequisitionItem({
      itemId: itemIds[1],
      status: "NOT_AVAILABLE",
    });
    expect(missingRemark.success).toBe(false);

    for (const itemId of itemIds.slice(1)) {
      const result = await respond.respondToRequisitionItem({
        itemId,
        status: "NOT_AVAILABLE",
        remark: "Not maintained at this branch.",
      });
      expect(result.success).toBe(true);
    }
  });

  it("closing waits for the auditor to accept the submitted item", async () => {
    const auditor = await as(lead);
    const early = await auditor.close.closeRequisition({ requisitionId });
    expect(early).toEqual({
      success: false,
      error: "1 item is not yet accepted or marked not available.",
    });

    const accepted = await auditor.review.reviewRequisitionItem({
      itemId: itemIds[0],
      status: "ACCEPTED",
    });
    expect(accepted.success).toBe(true);

    const bell = await integrationOwner.inAppNotification.count({
      where: {
        tenantId: tenantA,
        recipientId: branchHead.user.id,
        type: "requisition.item_accepted",
      },
    });
    expect(bell).toBe(1);

    const closed = await auditor.close.closeRequisition({ requisitionId });
    expect(closed.success).toBe(true);

    const requisition =
      await integrationOwner.dataRequisition.findUniqueOrThrow({
        where: { id: requisitionId },
      });
    expect(requisition.status).toBe("CLOSED");
    expect(requisition.closedById).toBe(lead.user.id);
  });

  it("every requisition write left an audit log row", async () => {
    const actions = await integrationOwner.auditLog.findMany({
      where: { tenantId: tenantA, actionType: { startsWith: "requisition." } },
      select: { actionType: true },
    });
    const kinds = new Set(actions.map((a) => a.actionType));
    for (const expected of [
      "requisition.created",
      "requisition.sent",
      "requisition.evidence_uploaded",
      "requisition.item_submitted",
      "requisition.item_marked_not_available",
      "requisition.item_accepted",
      "requisition.closed",
    ]) {
      expect(kinds).toContain(expected);
    }
  });
});

describe("requisition RLS", () => {
  it("tenant B sees none of tenant A's requisitions or items", async () => {
    const b = createTenantClient(prisma, tenantB);
    expect(await b.dataRequisition.count({ where: {} })).toBe(0);
    expect(await b.dataRequisitionItem.count({ where: {} })).toBe(0);

    const a = createTenantClient(prisma, tenantA);
    expect(
      await a.dataRequisition.count({ where: { tenantId: tenantA } }),
    ).toBe(1);
    expect(
      await a.dataRequisitionItem.count({ where: { tenantId: tenantA } }),
    ).toBeGreaterThan(0);
  });

  it("a requisition item cannot be written into another tenant", async () => {
    const requisition = await integrationOwner.dataRequisition.findFirstOrThrow(
      { where: { tenantId: tenantA }, select: { id: true } },
    );
    const b = createTenantClient(prisma, tenantB);
    await expect(
      b.dataRequisitionItem.create({
        data: {
          tenantId: tenantA,
          requisitionId: requisition.id,
          sortOrder: 99,
          title: "Sneaky",
        },
      }),
    ).rejects.toThrow();
  });
});
