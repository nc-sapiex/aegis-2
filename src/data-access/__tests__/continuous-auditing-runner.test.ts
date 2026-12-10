import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotifications: vi.fn(),
}));
vi.mock("@/lib/ca-data-schemas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ca-data-schemas")>()),
  validateDataset: vi.fn(),
}));

import {
  INGESTING_VALID_ROWS,
  executeCaRuleRun,
  ingestCaBatch,
  readableUploadWhere,
} from "../continuous-auditing-runner";
import { prismaForTenant } from "@/lib/prisma";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { CA_DOMAINS, validateDataset } from "@/lib/ca-data-schemas";
import type { Actor } from "@/lib/session-context";
import { TENANT_A, USER_A } from "@/test/factories";

const UPLOAD = "81818181-8181-4181-8181-818181818181";
const actor: Actor = { kind: "user", userId: USER_A, tenantId: TENANT_A };
const batch = {
  domain: "DEPOSITS" as const,
  sourceKind: "FILE_UPLOAD",
  fileName: "deposits.csv",
  asOfDate: "2026-11-30",
  headers: ["account_no"],
  rows: [],
};

const db = {
  caDataRow: { createMany: vi.fn() },
  caRule: { findMany: vi.fn() },
  caDataUpload: { findFirst: vi.fn(), findMany: vi.fn() },
};
const tx = {
  caDataUpload: {
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
};

function validated(validRows: number) {
  vi.mocked(validateDataset).mockReturnValue({
    report: { domain: "DEPOSITS", totalRows: validRows + 2, validRows },
    rows: Array.from({ length: validRows }, (_, i) => ({
      rowNumber: i + 2,
      rowKey: `A${i}`,
      branchCode: "BR001",
      data: {},
    })),
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prismaForTenant).mockReturnValue(db as never);
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _actor: unknown,
    _action: unknown,
    fn: (t: unknown) => unknown,
  ) => fn(tx)) as never);
  tx.caDataUpload.create.mockResolvedValue({ id: UPLOAD });
  tx.caDataUpload.updateMany.mockResolvedValue({ count: 1 });
  db.caDataRow.createMany.mockResolvedValue({ count: 1000 });
});

describe("readableUploadWhere", () => {
  it("selects only this tenant's uploads of the domain that hold rows, so an upload still being ingested is excluded", () => {
    expect(INGESTING_VALID_ROWS).toBe(0);
    expect(readableUploadWhere(TENANT_A, "LOANS")).toEqual({
      tenantId: TENANT_A,
      domain: "LOANS",
      validRows: { gt: 0 },
    });
  });
});

describe("ingestCaBatch", () => {
  it("creates the upload unreadable and makes it readable only after the last chunk", async () => {
    validated(2_500);

    const result = await ingestCaBatch(actor, batch, USER_A);

    expect(result.uploadId).toBe(UPLOAD);
    expect(tx.caDataUpload.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      validRows: INGESTING_VALID_ROWS,
      totalRows: 2_502,
    });
    expect(db.caDataRow.createMany).toHaveBeenCalledTimes(3);
    expect(tx.caDataUpload.updateMany).toHaveBeenCalledWith({
      where: { id: UPLOAD, tenantId: TENANT_A },
      data: { validRows: 2_500 },
    });
    const lastChunk = db.caDataRow.createMany.mock.invocationCallOrder[2];
    expect(lastChunk).toBeLessThan(
      tx.caDataUpload.updateMany.mock.invocationCallOrder[0],
    );
    expect(vi.mocked(withAuditedMutation).mock.calls.map((c) => c[1])).toEqual([
      "ca_data.uploaded",
      "ca_data.ingested",
    ]);
  });

  it("never makes an upload readable when a chunk fails, and removes it", async () => {
    validated(2_500);
    db.caDataRow.createMany
      .mockResolvedValueOnce({ count: 1000 })
      .mockRejectedValueOnce(new Error("connection reset"));

    await expect(ingestCaBatch(actor, batch, USER_A)).rejects.toThrow(
      "connection reset",
    );

    expect(tx.caDataUpload.updateMany).not.toHaveBeenCalled();
    expect(tx.caDataUpload.deleteMany).toHaveBeenCalledWith({
      where: { id: UPLOAD, tenantId: TENANT_A },
    });
  });

  it("records a file with no valid rows as it is, with nothing to flip", async () => {
    validated(0);

    await ingestCaBatch(actor, batch, USER_A);

    expect(tx.caDataUpload.create.mock.calls[0][0].data).toMatchObject({
      validRows: 0,
    });
    expect(db.caDataRow.createMany).not.toHaveBeenCalled();
    expect(tx.caDataUpload.updateMany).not.toHaveBeenCalled();
  });
});

describe("executeCaRuleRun dataset selection", () => {
  it("builds every domain's dataset from readable uploads only", async () => {
    db.caRule.findMany.mockResolvedValue([]);
    db.caDataUpload.findFirst.mockResolvedValue(null);
    vi.mocked(withAuditedMutation).mockResolvedValue({} as never);

    await executeCaRuleRun(actor, "MANUAL");

    expect(db.caDataUpload.findFirst).toHaveBeenCalledTimes(CA_DOMAINS.length);
    for (const [i, domain] of CA_DOMAINS.entries()) {
      expect(db.caDataUpload.findFirst.mock.calls[i][0].where).toEqual(
        readableUploadWhere(TENANT_A, domain),
      );
    }
  });

  it("loads the latest date's uploads with the same readable filter", async () => {
    const asOfDate = new Date("2026-11-30T00:00:00Z");
    db.caRule.findMany.mockResolvedValue([]);
    db.caDataUpload.findFirst.mockImplementation(
      async ({ where }: { where: { domain: string } }) =>
        where.domain === "DEPOSITS" ? { tenantId: TENANT_A, asOfDate } : null,
    );
    db.caDataUpload.findMany.mockResolvedValue([]);
    vi.mocked(withAuditedMutation).mockResolvedValue({} as never);

    await executeCaRuleRun(actor, "MANUAL");

    expect(db.caDataUpload.findMany).toHaveBeenCalledTimes(1);
    expect(db.caDataUpload.findMany.mock.calls[0][0].where).toEqual({
      ...readableUploadWhere(TENANT_A, "DEPOSITS"),
      asOfDate,
    });
  });
});
