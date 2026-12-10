import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  integrationOwner,
} from "../../../../tests/integration/harness";

/**
 * Regulatory hub (SDD M19) end to end against the database: bulk entry of an
 * inspection report's paras, para-to-action mapping, the ATR workflow with
 * maker-checker, reopen on RBI comments, and the once-per-level escalation.
 *
 * The module flag is mocked on: flag resolution has its own unit tests, and
 * this file is about the workflow writes.
 */

type Who = { id: string; roles: string[] };

let tenantId: string;

async function as(user: Who) {
  vi.resetModules();
  mockSessionModule(fakeSession({ id: user.id, tenantId, roles: user.roles }));
  vi.doMock("@/data-access/feature-flags", () => ({
    isFeatureEnabled: vi.fn(async () => true),
    getEnabledFeatures: vi.fn(async () => new Set(["core", "regulatory_hub"])),
    requireFeature: vi.fn(),
  }));
  return {
    ...(await import("../observations")),
    ...(await import("../atr")),
    ...(await import("../para-actions")),
    ...(await import("../escalation")),
  };
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

describe("regulatory hub ATR workflow", () => {
  let manager: Who;
  let cae1: Who;
  let cae2: Who;
  let owner: Who;

  beforeEach(async () => {
    await resetDatabase();
    tenantId = (await createTenant()).id;
    manager = {
      id: (await createUser(tenantId, ["AUDIT_MANAGER"])).id,
      roles: ["AUDIT_MANAGER"],
    };
    cae1 = { id: (await createUser(tenantId, ["CAE"])).id, roles: ["CAE"] };
    cae2 = { id: (await createUser(tenantId, ["CAE"])).id, roles: ["CAE"] };
    owner = {
      id: (await createUser(tenantId, ["BRANCH_HEAD"])).id,
      roles: ["BRANCH_HEAD"],
    };
  });

  it("bulk entry, action mapping, maker-checker, submission and reopen", async () => {
    let api = await as(manager);
    const bulk = await api.bulkCreateRegulatoryParas({
      source: "RBI_INSPECTION",
      referenceNo: "RBI/MUM/2026/INS-07",
      dateReceived: isoDaysAgo(10),
      responseDueDate: isoDaysAgo(-20),
      text: [
        "Para\tCategory\tSeverity\tObservation",
        "2.1\tCredit\tMajor\tValuation reports missing in 14 housing loans.",
        "2.2\tKYC/AML\tMinor\tPeriodic KYC update pending for 312 accounts.",
      ].join("\n"),
    });
    expect(bulk).toEqual({ success: true, data: { created: 2 } });

    const again = await api.bulkCreateRegulatoryParas({
      source: "RBI_INSPECTION",
      referenceNo: "RBI/MUM/2026/INS-07",
      dateReceived: isoDaysAgo(10),
      text: "2.1\tCredit\tMajor\tValuation reports missing in 14 housing loans.",
    });
    expect(again.success).toBe(false);

    const para = await integrationOwner.regulatoryObservation.findFirstOrThrow({
      where: { tenantId, paraNo: "2.1" },
    });
    expect(para.severity).toBe("HIGH");
    expect(para.riskCategory).toBe("CREDIT");
    expect(para.atrStatus).toBe("DRAFT");

    const mapped = await api.addParaAction({
      regulatoryObservationId: para.id,
      description: "Obtain valuation reports for all 14 accounts",
      ownerDepartment: "CREDIT",
      ownerUserId: owner.id,
    });
    expect(mapped.success).toBe(true);
    expect(
      await integrationOwner.inAppNotification.count({
        where: { tenantId, recipientId: owner.id },
      }),
    ).toBe(1);

    // CAE 1 drafts and sends for review, so CAE 1 is the maker.
    api = await as(cae1);
    expect(
      (
        await api.saveAtrDraft({
          id: para.id,
          atrText: "Valuations obtained; staff accountability examined.",
        })
      ).success,
    ).toBe(true);
    expect(
      await api.transitionAtr({ id: para.id, action: "submit_for_review" }),
    ).toEqual({
      success: true,
      data: { id: para.id, atrStatus: "UNDER_REVIEW" },
    });

    // Text is frozen under review.
    expect(
      (await api.saveAtrDraft({ id: para.id, atrText: "x" })).success,
    ).toBe(false);

    const self = await api.transitionAtr({ id: para.id, action: "approve" });
    expect(self.success).toBe(false);
    if (!self.success) expect(self.error).toMatch(/prepared/);

    // CAE 2 is the checker; CAE 2 was notified of the review request.
    expect(
      await integrationOwner.inAppNotification.count({
        where: { tenantId, recipientId: cae2.id },
      }),
    ).toBe(1);
    api = await as(cae2);
    expect(
      (await api.transitionAtr({ id: para.id, action: "approve" })).success,
    ).toBe(true);

    const noRef = await api.transitionAtr({
      id: para.id,
      action: "submit_to_authority",
      submissionDate: isoDaysAgo(0),
    });
    expect(noRef.success).toBe(false);

    expect(
      await api.transitionAtr({
        id: para.id,
        action: "submit_to_authority",
        submissionDate: isoDaysAgo(0),
        submissionReference: "UCB/ATR/2026/14",
      }),
    ).toEqual({ success: true, data: { id: para.id, atrStatus: "SUBMITTED" } });

    api = await as(manager);
    expect(
      (await api.transitionAtr({ id: para.id, action: "reopen" })).success,
    ).toBe(false);
    expect(
      (
        await api.transitionAtr({
          id: para.id,
          action: "reopen",
          comment: "RO wants branch-wise evidence of valuation.",
        })
      ).success,
    ).toBe(true);

    const after = await integrationOwner.regulatoryObservation.findFirstOrThrow(
      {
        where: { id: para.id, tenantId },
      },
    );
    expect(after).toMatchObject({
      atrStatus: "REOPENED",
      atrPreparedById: cae1.id,
      atrApprovedById: null,
      submittedById: cae2.id,
      submissionReference: "UCB/ATR/2026/14",
      rbiComments: "RO wants branch-wise evidence of valuation.",
      reopenCount: 1,
    });
    const events = await integrationOwner.regulatoryAtrEvent.findMany({
      where: { tenantId, regulatoryObservationId: para.id },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((e) => e.action)).toEqual([
      "submit_for_review",
      "approve",
      "submit_to_authority",
      "reopen",
    ]);
  });

  it("escalates an aged para once per level", async () => {
    const api = await as(manager);
    const created = await api.createRegulatoryObservation({
      source: "STATUTORY_AUDIT",
      referenceNo: "SA/LFAR/2025-26",
      paraNo: "7",
      dateReceived: isoDaysAgo(200),
      severity: "MEDIUM",
      description: "Suspense balances unreconciled beyond 180 days.",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    const first = await api.runRegulatoryEscalation();
    expect(first.success).toBe(true);
    if (first.success) {
      expect(first.data.escalated).toBe(1);
      // owner side: the creator; CAE side: both CAEs.
      expect(first.data.notifications).toBe(3);
    }
    const row = await integrationOwner.regulatoryObservation.findFirstOrThrow({
      where: { id: created.data.id, tenantId },
    });
    expect(row.escalationLevel).toBe(3);

    const second = await api.runRegulatoryEscalation();
    expect(second).toEqual({
      success: true,
      data: { escalated: 0, notifications: 0 },
    });
  });

  it("refuses a role without regulatory:manage", async () => {
    const api = await as(owner);
    const result = await api.createRegulatoryObservation({
      source: "RBI_INSPECTION",
      referenceNo: "X",
      dateReceived: isoDaysAgo(1),
      severity: "LOW",
      description: "Should never be written.",
    });
    expect(result.success).toBe(false);
    expect(
      await integrationOwner.regulatoryObservation.count({
        where: { tenantId },
      }),
    ).toBe(0);
  });
});
