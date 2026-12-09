import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn(() => ({ kind: "user" })),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
  createInAppNotifications: vi.fn(),
}));
vi.mock("@/data-access/feature-flags", () => ({
  isFeatureEnabled: vi.fn(),
}));
vi.mock("@/data-access/continuous-auditing-runner", () => ({
  ingestCaBatch: vi.fn(),
  executeCaRuleRun: vi.fn(),
}));

import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { ingestCaBatch } from "@/data-access/continuous-auditing-runner";
import { changeExceptionStatus, assignExceptions } from "../triage";
import { escalateExceptions } from "../escalate";
import { uploadCaData } from "../upload-data";
import { saveCaRule, installCaRulePack } from "../rules";
import { fakeSession, TENANT_A, USER_A, USER_B } from "@/test/factories";
import type { Role } from "@/lib/permissions";

const EX1 = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const EX2 = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2";
const MODULE = "c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3";

function asRoles(roles: Role[]) {
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles }) as never,
  );
}

function runTxWith(tx: unknown) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _a: unknown,
    _b: unknown,
    fn: (t: unknown) => unknown,
  ) => fn(tx)) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
});

describe("guards", () => {
  it("rejects triage without ca:triage", async () => {
    asRoles(["RISK_HEAD"]); // ca:read only
    const result = await changeExceptionStatus({
      ids: [EX1],
      to: "UNDER_REVIEW",
    });
    expect(result).toEqual({
      success: false,
      error: "You do not have permission to triage exceptions.",
    });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("rejects every write while the module flag is off", async () => {
    asRoles(["CAE"]);
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const result = await changeExceptionStatus({
      ids: [EX1],
      to: "UNDER_REVIEW",
    });
    expect(result).toEqual({
      success: false,
      error: "Continuous auditing is not enabled for this bank.",
    });
    expect(isFeatureEnabled).toHaveBeenCalledWith(
      TENANT_A,
      "continuous_auditing",
    );
  });

  it("keeps rule management to ca:manage", async () => {
    asRoles(["LEAD_AUDITOR"]);
    expect(await installCaRulePack("credit")).toEqual({
      success: false,
      error: "You do not have permission to manage rules.",
    });
  });

  it("refuses escalation to a triager who cannot author observations", async () => {
    asRoles(["AUDIT_MANAGER"]);
    const result = await escalateExceptions({
      ids: [EX1],
      moduleId: MODULE,
      pertainsTo: "OPERATIONS",
      title: "Suspense entries aged",
      recommendation: "Clear them",
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});

describe("changeExceptionStatus", () => {
  it("applies allowed moves, skips the rest, and appends the note", async () => {
    asRoles(["LEAD_AUDITOR"]);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    runTxWith({
      dataException: {
        findMany: vi.fn().mockResolvedValue([
          { id: EX1, status: "UNDER_REVIEW", notes: null },
          { id: EX2, status: "ESCALATED", notes: null },
        ]),
        updateMany,
      },
    });
    const result = await changeExceptionStatus({
      ids: [EX1, EX2],
      to: "EXPLAINED",
      note: "Voucher seen",
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.updated).toBe(1);
    expect(result.data.skipped.map((s) => s.id)).toEqual([EX2]);
    expect(updateMany).toHaveBeenCalledTimes(1);
    const call = updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: EX1, tenantId: TENANT_A });
    expect(call.data.status).toBe("EXPLAINED");
    expect(call.data.notes).toMatch(/Test User: Explained: Voucher seen$/);
  });

  it("rejects a note-less close before touching the database", async () => {
    asRoles(["CAE"]);
    const updateMany = vi.fn();
    runTxWith({
      dataException: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: EX1, status: "OPEN", notes: null }]),
        updateMany,
      },
    });
    const result = await changeExceptionStatus({ ids: [EX1], to: "CLOSED" });
    expect(result.success && result.data.updated).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("assignExceptions", () => {
  it("notifies a new assignee in the same transaction", async () => {
    asRoles(["CAE"]);
    const tx = {
      user: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: USER_B, roles: ["LEAD_AUDITOR"] }),
      },
      dataException: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
    };
    runTxWith(tx);
    const result = await assignExceptions({
      ids: [EX1, EX2],
      assigneeId: USER_B,
    });
    expect(result).toEqual({ success: true, data: { updated: 2 } });
    expect(createInAppNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ recipientId: USER_B, tenantId: TENANT_A }),
    );
  });

  it("refuses an assignee who cannot triage", async () => {
    asRoles(["CAE"]);
    runTxWith({
      user: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: USER_B, roles: ["AUDITOR"] }),
      },
      dataException: { updateMany: vi.fn() },
    });
    const result = await assignExceptions({ ids: [EX1], assigneeId: USER_B });
    expect(result).toEqual({
      success: false,
      error: "The assignee cannot triage exceptions.",
    });
  });
});

describe("escalateExceptions", () => {
  it("drafts one observation at the highest severity and marks the exceptions escalated", async () => {
    asRoles(["LEAD_AUDITOR"]);
    const observationCreate = vi.fn().mockResolvedValue({ id: "obs-1" });
    const timelineCreate = vi.fn();
    const updateMany = vi.fn();
    runTxWith({
      dataException: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: EX1,
            status: "OPEN",
            severity: "MEDIUM",
            branchId: "br-1",
            branchCode: "B01",
            rowRef: "G1",
            notes: null,
            assigneeId: USER_A,
            detectedAt: new Date("2026-12-01T00:00:00Z"),
            rule: { code: "OP-01", name: "Suspense" },
          },
          {
            id: EX2,
            status: "UNDER_REVIEW",
            severity: "HIGH",
            branchId: "br-1",
            branchCode: "B01",
            rowRef: "G2",
            notes: null,
            assigneeId: null,
            detectedAt: new Date("2026-12-02T00:00:00Z"),
            rule: { code: "OP-01", name: "Suspense" },
          },
        ]),
        updateMany,
      },
      auditModule: { findFirst: vi.fn().mockResolvedValue({ id: MODULE }) },
      observation: { create: observationCreate },
      observationTimeline: { create: timelineCreate },
    });
    const result = await escalateExceptions({
      ids: [EX1, EX2],
      moduleId: MODULE,
      pertainsTo: "OPERATIONS",
      title: "Suspense entries aged",
      recommendation: "Clear them",
    });
    expect(result).toEqual({
      success: true,
      data: { observationId: "obs-1", escalated: 2 },
    });
    const data = observationCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT_A,
      severity: "HIGH",
      status: "DRAFT",
      branchId: "br-1",
      createdById: USER_A,
    });
    expect(data.description).toContain("OP-01 Suspense · G1 · branch B01");
    expect(timelineCreate).toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany.mock.calls[0][0].data).toMatchObject({
      status: "ESCALATED",
      observationId: "obs-1",
    });
  });

  it("refuses to escalate a closed exception", async () => {
    asRoles(["LEAD_AUDITOR"]);
    runTxWith({
      dataException: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: EX1, status: "CLOSED", rule: { code: "X", name: "Y" } },
          ]),
      },
    });
    const result = await escalateExceptions({
      ids: [EX1],
      moduleId: MODULE,
      pertainsTo: "OPERATIONS",
      title: "Closed one",
      recommendation: "Nothing to do",
    });
    expect(result).toEqual({
      success: false,
      error: "1 selected exception is already escalated or closed.",
    });
  });
});

describe("uploadCaData", () => {
  function form(entries: Record<string, string | File>) {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  }

  it("rejects a non-CSV file", async () => {
    asRoles(["CAE"]);
    const result = await uploadCaData(
      form({
        domain: "GL",
        asOfDate: "2026-12-01",
        file: new File(["x"], "gl.xlsx"),
      }),
    );
    expect(result).toEqual({ success: false, error: "Upload a .csv file." });
  });

  it("hands a parsed batch to ingestion", async () => {
    asRoles(["AUDIT_MANAGER"]);
    vi.mocked(ingestCaBatch).mockResolvedValue({
      uploadId: "u1",
      report: {} as never,
    });
    const result = await uploadCaData(
      form({
        domain: "STAFF",
        asOfDate: "2026-12-01",
        file: new File(
          ["Employee ID,Name,Branch Code\nE1,Asha,B01"],
          "staff.csv",
        ),
      }),
    );
    expect(result.success).toBe(true);
    const [, batch, uploadedBy] = vi.mocked(ingestCaBatch).mock.calls[0];
    expect(batch).toMatchObject({
      domain: "STAFF",
      sourceKind: "FILE_UPLOAD",
      asOfDate: "2026-12-01",
      headers: ["Employee ID", "Name", "Branch Code"],
    });
    expect(uploadedBy).toBe(USER_A);
  });
});

describe("saveCaRule", () => {
  it("rejects a definition naming a field the domain does not declare", async () => {
    asRoles(["CAE"]);
    const result = await saveCaRule({
      code: "BK-01",
      name: "Bank rule",
      category: "CASH",
      domain: "GL",
      severity: "LOW",
      isActive: true,
      definition: JSON.stringify({
        kind: "row",
        when: { op: "gt", field: "balance", value: 1 },
      }),
    });
    expect(result).toEqual({
      success: false,
      error: 'Unknown GL field "balance"',
    });
  });

  it("rejects malformed JSON", async () => {
    asRoles(["CAE"]);
    const result = await saveCaRule({
      code: "BK-01",
      name: "Bank rule",
      category: "CASH",
      domain: "GL",
      severity: "LOW",
      isActive: true,
      definition: "{nope",
    });
    expect(result).toEqual({
      success: false,
      error: "Rule definition is not valid JSON",
    });
  });
});
