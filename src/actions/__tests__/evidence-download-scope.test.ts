import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/data-access/audit-context", () => ({
  setAuditContext: vi.fn(),
  AUDIT_ACTION_TYPES: {},
}));
vi.mock("@/data-access/auditee", () => ({ getUserBranches: vi.fn() }));
vi.mock("@/data-access/notifications", () => ({
  createNotification: vi.fn(),
}));
vi.mock("@/lib/s3", () => ({
  validateFileType: vi.fn(),
  generateS3Key: vi.fn(),
  generateUploadUrl: vi.fn(),
  generateDownloadUrl: vi.fn().mockResolvedValue("https://store/get"),
  verifyUpload: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getEvidenceDownloadUrl } from "../auditee";
import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { generateDownloadUrl } from "@/lib/s3";
import { TENANT_A, fakeDb, fakeSession } from "@/test/factories";

const EVIDENCE_A = "63636363-6363-4363-8363-636363636363";

/**
 * The observation evidence reader must never serve a requisition item's file:
 * those need branch or team scope, which only
 * getRequisitionEvidenceDownloadUrl checks.
 */
describe("getEvidenceDownloadUrl excludes requisition evidence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["LEAD_AUDITOR"] }) as never,
    );
  });

  it("filters out rows whose parent is a requisition item", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    vi.mocked(prismaForTenant).mockReturnValue(
      fakeDb({ evidence: { findFirst } }),
    );

    const result = await getEvidenceDownloadUrl(EVIDENCE_A);

    expect(result).toEqual({ success: false, error: "Evidence not found." });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: EVIDENCE_A,
          tenantId: TENANT_A,
          deletedAt: null,
          requisitionItemId: null,
        },
      }),
    );
    expect(generateDownloadUrl).not.toHaveBeenCalled();
  });
});
