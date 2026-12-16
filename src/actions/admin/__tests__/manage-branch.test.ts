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
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { updateBranchProfile } from "../manage-branch";
import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { BRANCH_A, TENANT_A, fakeDb, fakeSession } from "@/test/factories";

const BUSINESS_LINE_KEYS = [
  "hasForex",
  "hasCurrencyChest",
  "hasGovtBusiness",
  "hasLockers",
  "hasAtm",
  "loanProducts",
];

describe("updateBranchProfile business lines", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;

  beforeEach(() => {
    vi.clearAllMocks();
    db = fakeDb({
      branch: {
        findFirst: vi.fn().mockResolvedValue({ id: BRANCH_A }),
        update: vi.fn().mockResolvedValue({ id: BRANCH_A }),
      },
    });
    vi.mocked(prismaForTenant).mockReturnValue(db);
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["SYSTEM_ADMIN"] }) as never,
    );
    vi.mocked(withAuditedMutation).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (async (_actor: unknown, _action: unknown, fn: any) => fn(db)) as never,
    );
  });

  it("writes the six business-line fields, loan products ordered and de-duplicated", async () => {
    const result = await updateBranchProfile({
      branchId: BRANCH_A,
      hasForex: true,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: true,
      hasAtm: false,
      loanProducts: ["MSME", "GOLD", "MSME"],
    });

    expect(result).toEqual({ success: true, data: null });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "branch.updated",
      expect.any(Function),
    );
    expect(db.branch.update).toHaveBeenCalledWith({
      where: { id: BRANCH_A },
      data: {
        hasForex: true,
        hasCurrencyChest: false,
        hasGovtBusiness: false,
        hasLockers: true,
        hasAtm: false,
        loanProducts: ["GOLD", "MSME"],
      },
    });
  });

  it("leaves business lines alone when they are not sent", async () => {
    const result = await updateBranchProfile({
      branchId: BRANCH_A,
      zoneId: null,
    });

    expect(result).toEqual({ success: true, data: null });
    const data = db.branch.update.mock.calls[0][0].data;
    expect(data).toEqual({ zoneId: null });
    for (const key of BUSINESS_LINE_KEYS) expect(data).not.toHaveProperty(key);
  });

  it("rejects an unknown loan product and writes nothing", async () => {
    const result = await updateBranchProfile({
      branchId: BRANCH_A,
      loanProducts: ["GOLD", "EDUCATION"],
    } as never);

    expect(result).toEqual({
      success: false,
      error: "Unknown loan product: EDUCATION",
    });
    expect(withAuditedMutation).not.toHaveBeenCalled();
    expect(db.branch.update).not.toHaveBeenCalled();
  });

  it("refuses a caller without admin:system", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["BRANCH_HEAD"] }) as never,
    );

    const result = await updateBranchProfile({
      branchId: BRANCH_A,
      hasLockers: true,
    });

    expect(result).toEqual({ success: false, error: "Permission denied." });
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses another tenant's branch", async () => {
    db.branch.findFirst.mockResolvedValue(null);

    const result = await updateBranchProfile({
      branchId: BRANCH_A,
      hasLockers: true,
    });

    expect(result).toEqual({ success: false, error: "Branch not found." });
    expect(db.branch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: BRANCH_A, tenantId: TENANT_A },
      }),
    );
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});
