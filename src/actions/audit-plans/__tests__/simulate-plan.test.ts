import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { simulatePlan } from "../simulate-plan";
import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { BRANCH_A, USER_A, fakeSession } from "@/test/factories";

function withBranch(branch: {
  ramScore: string | null;
  ramRating: string | null;
}) {
  vi.mocked(prismaForTenant).mockReturnValue({
    branch: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: BRANCH_A,
          code: "A001",
          name: "Branch A",
          lastAuditDate: null,
          auditFrequency: null,
          ...branch,
        },
      ]),
    },
  } as never);
}

const simulate = (rating: string) =>
  simulatePlan({
    fiscalYear: "2026-27",
    overrides: [{ branchId: BRANCH_A, rating: rating as never }],
  });

describe("simulatePlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ userId: USER_A, roles: ["AUDIT_MANAGER"] }) as never,
    );
  });

  it("starts from the stored rating, not the average", async () => {
    withBranch({ ramScore: "2.00", ramRating: "HIGH" });
    const result = await simulate("LOW");

    expect(result.data?.results[0]).toMatchObject({
      originalRating: "HIGH",
      simulatedRating: "LOW",
      originalFrequency: 12,
      simulatedFrequency: 24,
      changed: true,
    });
    expect(result.data?.summary).toMatchObject({
      highRiskOriginal: 1,
      highRiskSimulated: 0,
      lowRiskSimulated: 1,
    });
  });

  it("keeps today's rating for a branch not yet rated by the matrix", async () => {
    withBranch({ ramScore: "3.20", ramRating: null });
    const result = await simulate("VERY_HIGH");

    expect(result.data?.results[0].originalRating).toBe("MEDIUM");
    expect(result.data?.summary.highRiskSimulated).toBe(1);
  });

  it("refuses a rating that is not on the scale", async () => {
    withBranch({ ramScore: null, ramRating: null });
    expect((await simulate("SEVERE")).success).toBe(false);
  });
});
