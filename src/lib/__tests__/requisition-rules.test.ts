import { describe, it, expect } from "vitest";
import {
  canChangeItems,
  canCloseRequisition,
  canSendRequisition,
  canStartRequisition,
  canUploadToItem,
  checkItemTransition,
  isBranchScopedRequisitionReader,
  progressLabel,
  requisitionProgress,
  resolveRequisitionTemplate,
  type RequisitionItemStatus,
} from "@/lib/requisition-rules";

const BRANCH = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

// ─── Item transitions ──────────────────────────────────────────────────────

describe("checkItemTransition — branch side", () => {
  it.each<[RequisitionItemStatus, RequisitionItemStatus]>([
    ["REQUESTED", "SUBMITTED"],
    ["RETURNED", "SUBMITTED"],
  ])("allows %s → %s without a remark", (from, to) => {
    expect(
      checkItemTransition({
        side: "branch",
        requisitionStatus: "SENT",
        from,
        to,
      }),
    ).toEqual({ ok: true });
  });

  it.each<RequisitionItemStatus>(["REQUESTED", "RETURNED"])(
    "allows %s → NOT_AVAILABLE with a remark",
    (from) => {
      expect(
        checkItemTransition({
          side: "branch",
          requisitionStatus: "SENT",
          from,
          to: "NOT_AVAILABLE",
          remark: "Register lost in the 2024 flood; FIR copy attached.",
        }),
      ).toEqual({ ok: true });
    },
  );

  it("requires a remark for NOT_AVAILABLE", () => {
    const result = checkItemTransition({
      side: "branch",
      requisitionStatus: "SENT",
      from: "REQUESTED",
      to: "NOT_AVAILABLE",
      remark: "   ",
    });
    expect(result).toEqual({
      ok: false,
      error: "Say why the item is not available.",
    });
  });

  it.each<[RequisitionItemStatus, RequisitionItemStatus]>([
    ["SUBMITTED", "SUBMITTED"],
    ["SUBMITTED", "NOT_AVAILABLE"],
    ["ACCEPTED", "SUBMITTED"],
    ["NOT_AVAILABLE", "SUBMITTED"],
    ["REQUESTED", "ACCEPTED"],
    ["REQUESTED", "RETURNED"],
  ])("refuses %s → %s", (from, to) => {
    const result = checkItemTransition({
      side: "branch",
      requisitionStatus: "SENT",
      from,
      to,
      remark: "x",
    });
    expect(result.ok).toBe(false);
  });
});

describe("checkItemTransition — auditor side", () => {
  it("allows SUBMITTED → ACCEPTED without a remark", () => {
    expect(
      checkItemTransition({
        side: "auditor",
        requisitionStatus: "SENT",
        from: "SUBMITTED",
        to: "ACCEPTED",
      }),
    ).toEqual({ ok: true });
  });

  it("allows SUBMITTED → RETURNED with a remark", () => {
    expect(
      checkItemTransition({
        side: "auditor",
        requisitionStatus: "SENT",
        from: "SUBMITTED",
        to: "RETURNED",
        remark: "Trial balance is unsigned.",
      }),
    ).toEqual({ ok: true });
  });

  it("requires a remark for RETURNED", () => {
    const result = checkItemTransition({
      side: "auditor",
      requisitionStatus: "SENT",
      from: "SUBMITTED",
      to: "RETURNED",
    });
    expect(result).toEqual({
      ok: false,
      error: "Say what the branch must correct before returning the item.",
    });
  });

  it.each<[RequisitionItemStatus, RequisitionItemStatus]>([
    ["REQUESTED", "ACCEPTED"],
    ["RETURNED", "ACCEPTED"],
    ["NOT_AVAILABLE", "RETURNED"],
    ["ACCEPTED", "RETURNED"],
    ["SUBMITTED", "NOT_AVAILABLE"],
    ["SUBMITTED", "SUBMITTED"],
  ])("refuses %s → %s", (from, to) => {
    const result = checkItemTransition({
      side: "auditor",
      requisitionStatus: "SENT",
      from,
      to,
      remark: "x",
    });
    expect(result.ok).toBe(false);
  });
});

describe("checkItemTransition — requisition status", () => {
  it("refuses any move on a draft", () => {
    expect(
      checkItemTransition({
        side: "branch",
        requisitionStatus: "DRAFT",
        from: "REQUESTED",
        to: "SUBMITTED",
      }),
    ).toEqual({
      ok: false,
      error: "This requisition has not been sent to the branch yet.",
    });
  });

  it("refuses any move once closed", () => {
    expect(
      checkItemTransition({
        side: "auditor",
        requisitionStatus: "CLOSED",
        from: "SUBMITTED",
        to: "ACCEPTED",
      }),
    ).toEqual({ ok: false, error: "This requisition is closed." });
  });

  it("refuses an over-long remark", () => {
    const result = checkItemTransition({
      side: "branch",
      requisitionStatus: "SENT",
      from: "REQUESTED",
      to: "NOT_AVAILABLE",
      remark: "x".repeat(2001),
    });
    expect(result.ok).toBe(false);
  });
});

describe("canUploadToItem", () => {
  it.each<RequisitionItemStatus>(["REQUESTED", "RETURNED"])(
    "allows uploads to a %s item on a sent requisition",
    (itemStatus) => {
      expect(
        canUploadToItem({ requisitionStatus: "SENT", itemStatus }),
      ).toEqual({ ok: true });
    },
  );

  it.each<RequisitionItemStatus>(["SUBMITTED", "ACCEPTED", "NOT_AVAILABLE"])(
    "refuses uploads to a %s item",
    (itemStatus) => {
      expect(
        canUploadToItem({ requisitionStatus: "SENT", itemStatus }).ok,
      ).toBe(false);
    },
  );

  it("refuses uploads while the requisition is a draft or closed", () => {
    expect(
      canUploadToItem({ requisitionStatus: "DRAFT", itemStatus: "REQUESTED" })
        .ok,
    ).toBe(false);
    expect(
      canUploadToItem({ requisitionStatus: "CLOSED", itemStatus: "RETURNED" })
        .ok,
    ).toBe(false);
  });
});

// ─── Lifecycle ─────────────────────────────────────────────────────────────

describe("canStartRequisition", () => {
  it.each(["PLANNED", "TEAM_ASSIGNED"])("allows a %s engagement", (status) => {
    expect(
      canStartRequisition({ engagementStatus: status, branchId: BRANCH }),
    ).toEqual({ ok: true });
  });

  it("refuses an engagement in fieldwork", () => {
    expect(
      canStartRequisition({ engagementStatus: "IN_PROGRESS", branchId: BRANCH })
        .ok,
    ).toBe(false);
  });

  it("refuses an engagement with no branch", () => {
    const result = canStartRequisition({
      engagementStatus: "PLANNED",
      branchId: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not linked to a branch/);
  });
});

describe("canSendRequisition", () => {
  const base = {
    status: "DRAFT" as const,
    itemCount: 3,
    engagementStatus: "PLANNED",
    branchId: BRANCH,
  };

  it("allows a draft with items on a planned engagement", () => {
    expect(canSendRequisition(base)).toEqual({ ok: true });
  });

  it("allows a team-assigned engagement", () => {
    expect(
      canSendRequisition({ ...base, engagementStatus: "TEAM_ASSIGNED" }),
    ).toEqual({ ok: true });
  });

  it("refuses an empty draft", () => {
    expect(canSendRequisition({ ...base, itemCount: 0 })).toEqual({
      ok: false,
      error: "Add at least one item before sending.",
    });
  });

  it("refuses a requisition already sent", () => {
    expect(canSendRequisition({ ...base, status: "SENT" }).ok).toBe(false);
    expect(canSendRequisition({ ...base, status: "CLOSED" }).ok).toBe(false);
  });

  it.each(["OPENING_MEETING", "IN_PROGRESS", "COMPLETED", "CANCELLED"])(
    "refuses a %s engagement",
    (engagementStatus) => {
      expect(canSendRequisition({ ...base, engagementStatus }).ok).toBe(false);
    },
  );

  it("refuses an engagement with no branch", () => {
    expect(canSendRequisition({ ...base, branchId: null }).ok).toBe(false);
  });
});

describe("canChangeItems", () => {
  it.each(["add", "edit", "remove"] as const)(
    "allows %s on a draft",
    (change) => {
      expect(canChangeItems({ status: "DRAFT", change })).toEqual({ ok: true });
    },
  );

  it("allows only adding once sent", () => {
    expect(canChangeItems({ status: "SENT", change: "add" })).toEqual({
      ok: true,
    });
    expect(canChangeItems({ status: "SENT", change: "edit" }).ok).toBe(false);
    expect(canChangeItems({ status: "SENT", change: "remove" }).ok).toBe(false);
  });

  it.each(["add", "edit", "remove"] as const)(
    "refuses %s once closed",
    (change) => {
      expect(canChangeItems({ status: "CLOSED", change }).ok).toBe(false);
    },
  );
});

describe("canCloseRequisition", () => {
  it("allows closing when every item is accepted or not available", () => {
    expect(
      canCloseRequisition({
        status: "SENT",
        items: [{ status: "ACCEPTED" }, { status: "NOT_AVAILABLE" }],
      }),
    ).toEqual({ ok: true });
  });

  it.each<RequisitionItemStatus>(["REQUESTED", "SUBMITTED", "RETURNED"])(
    "refuses while an item is %s",
    (status) => {
      const result = canCloseRequisition({
        status: "SENT",
        items: [{ status: "ACCEPTED" }, { status }],
      });
      expect(result).toEqual({
        ok: false,
        error: "1 item is not yet accepted or marked not available.",
      });
    },
  );

  it("refuses a draft and a closed requisition", () => {
    expect(canCloseRequisition({ status: "DRAFT", items: [] }).ok).toBe(false);
    expect(canCloseRequisition({ status: "CLOSED", items: [] }).ok).toBe(false);
  });
});

// ─── Progress ──────────────────────────────────────────────────────────────

describe("requisitionProgress", () => {
  it("counts submitted, accepted and not available as received", () => {
    const progress = requisitionProgress([
      { status: "REQUESTED" },
      { status: "SUBMITTED" },
      { status: "ACCEPTED" },
      { status: "NOT_AVAILABLE" },
      { status: "RETURNED" },
      { status: "ACCEPTED" },
    ]);
    expect(progress).toEqual({
      total: 6,
      received: 4,
      requested: 1,
      submitted: 1,
      accepted: 2,
      notAvailable: 1,
      returned: 1,
    });
    expect(progressLabel(progress)).toBe("Requisition: 4 of 6 received");
  });

  it("is all zeros for no items", () => {
    expect(requisitionProgress([]).received).toBe(0);
    expect(requisitionProgress([]).total).toBe(0);
  });
});

// ─── Scope ─────────────────────────────────────────────────────────────────

describe("isBranchScopedRequisitionReader", () => {
  it("scopes a branch head", () => {
    expect(isBranchScopedRequisitionReader(["BRANCH_HEAD"])).toBe(true);
  });

  it("does not scope a branch head who also holds a team role", () => {
    expect(
      isBranchScopedRequisitionReader(["BRANCH_HEAD", "AUDIT_MANAGER"]),
    ).toBe(false);
  });

  it("does not scope team roles", () => {
    expect(isBranchScopedRequisitionReader(["LEAD_AUDITOR"])).toBe(false);
    expect(isBranchScopedRequisitionReader(["CAE"])).toBe(false);
  });

  it("does not treat a role without requisition access as a branch reader", () => {
    expect(isBranchScopedRequisitionReader(["AUDITEE"])).toBe(false);
  });
});

// ─── Template ──────────────────────────────────────────────────────────────

describe("resolveRequisitionTemplate", () => {
  const fallback = [{ title: "Trial balance", description: "Signed." }];

  it("falls back when settings carry no template", () => {
    expect(resolveRequisitionTemplate(null, fallback)).toEqual(fallback);
    expect(resolveRequisitionTemplate({}, fallback)).toEqual(fallback);
    expect(
      resolveRequisitionTemplate({ requisitionTemplate: "nope" }, fallback),
    ).toEqual(fallback);
  });

  it("returns a copy of the fallback, not the same objects", () => {
    const resolved = resolveRequisitionTemplate(null, fallback);
    expect(resolved[0]).not.toBe(fallback[0]);
  });

  it("uses the stored template, trimming and dropping malformed entries", () => {
    expect(
      resolveRequisitionTemplate(
        {
          requisitionTemplate: [
            { title: "  Locker register ", description: " Rent dues " },
            { title: "Cash book" },
            { title: "" },
            { description: "orphan" },
            null,
            42,
          ],
        },
        fallback,
      ),
    ).toEqual([
      { title: "Locker register", description: "Rent dues" },
      { title: "Cash book", description: "" },
    ]);
  });

  it("honours a stored empty template", () => {
    expect(
      resolveRequisitionTemplate({ requisitionTemplate: [] }, fallback),
    ).toEqual([]);
  });
});
