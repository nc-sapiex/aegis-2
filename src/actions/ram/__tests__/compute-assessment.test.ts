import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn((s: { user: { id: string; tenantId: string } }) => ({
    kind: "user" as const,
    userId: s.user.id,
    tenantId: s.user.tenantId,
  })),
}));
vi.mock("@/lib/repeat-finding-detector", () => ({
  detectRepeatFindingsForBranch: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { computeRamAssessment } from "../compute-assessment";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { detectRepeatFindingsForBranch } from "@/lib/repeat-finding-detector";
import { BRANCH_A, USER_A, fakeSession } from "@/test/factories";

const ASSESSMENT_A = "51515151-5151-4151-8151-515151515151";
const PARAM_A = "61616161-6161-4161-8161-616161616161";
const PARAM_B = "62626262-6262-4262-8262-626262626262";

function scoreRow(
  paramConfigId: string,
  code: string,
  score: number,
  weight: number,
) {
  return {
    paramConfigId,
    score,
    paramConfig: {
      code,
      weight,
      category: code.startsWith("BR") ? "BUSINESS_RISK" : "CONTROL_RISK",
    },
  };
}

function assessmentTx(options: {
  scores: ReturnType<typeof scoreRow>[];
  activeParamIds: string[];
  status?: string;
  /** The latest approved assessment from an earlier year, if any. */
  previous?: Record<string, unknown> | null;
}) {
  const tx = {
    ramAssessment: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce({
          id: ASSESSMENT_A,
          branchId: BRANCH_A,
          assessmentYear: "2026-27",
          status: options.status ?? "DRAFT",
          scores: options.scores,
        })
        .mockResolvedValueOnce(options.previous ?? null),
      update: vi.fn().mockResolvedValue({
        id: ASSESSMENT_A,
        compositeScore: 4.8,
        riskCategory: "HIGH",
        auditFrequency: 12,
      }),
    },
    ramParameterConfig: {
      findMany: vi
        .fn()
        .mockResolvedValue(options.activeParamIds.map((id) => ({ id }))),
    },
    branch: {
      update: vi.fn(),
    },
  };
  return tx;
}

describe("computeRamAssessment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ userId: USER_A, roles: ["AUDIT_MANAGER"] }) as never,
    );
    vi.mocked(detectRepeatFindingsForBranch).mockResolvedValue({
      branchId: BRANCH_A,
      hasRepeatFindings: false,
      repeatCount: 0,
      totalPriorFindings: 0,
      repeatRatio: 0,
      repeatFindings: [],
    });
  });

  it("refuses a partial parameter set and does not write Branch.ramScore", async () => {
    const tx = assessmentTx({
      scores: [scoreRow(PARAM_A, "CR-01", 1, 0.05)],
      activeParamIds: [PARAM_A, PARAM_B],
    });
    vi.mocked(withAuditedMutation).mockImplementation((async (
      _actor: unknown,
      _action: unknown,
      fn: (t: typeof tx) => Promise<unknown>,
    ) => fn(tx)) as never);

    const result = await computeRamAssessment({ assessmentId: ASSESSMENT_A });

    expect(result).toEqual({
      success: false,
      error: "Please score all parameters before computing.",
    });
    expect(tx.ramAssessment.update).not.toHaveBeenCalled();
    expect(tx.branch.update).not.toHaveBeenCalled();
  });

  it("computes a complete set without publishing Branch.ramScore", async () => {
    const tx = assessmentTx({
      scores: [
        scoreRow(PARAM_A, "CR-01", 1, 0.05),
        scoreRow(PARAM_B, "BR-01", 5, 0.95),
      ],
      activeParamIds: [PARAM_A, PARAM_B],
    });
    vi.mocked(withAuditedMutation).mockImplementation((async (
      _actor: unknown,
      _action: unknown,
      fn: (t: typeof tx) => Promise<unknown>,
    ) => fn(tx)) as never);

    const result = await computeRamAssessment({ assessmentId: ASSESSMENT_A });

    expect(result.success).toBe(true);
    expect(tx.ramAssessment.update).toHaveBeenCalledTimes(1);
    expect(tx.branch.update).not.toHaveBeenCalled();
  });

  function runWith(tx: ReturnType<typeof assessmentTx>) {
    vi.mocked(withAuditedMutation).mockImplementation((async (
      _actor: unknown,
      _action: unknown,
      fn: (t: typeof tx) => Promise<unknown>,
    ) => fn(tx)) as never);
    return computeRamAssessment({ assessmentId: ASSESSMENT_A });
  }

  const bothParams = [PARAM_A, PARAM_B];
  const lowBusinessHighControl = [
    scoreRow(PARAM_A, "BR-01", 1.5, 0.5),
    scoreRow(PARAM_B, "CR-01", 4.5, 0.5),
  ];

  it("stores both risks and rates the branch from the matrix", async () => {
    const tx = assessmentTx({
      scores: lowBusinessHighControl,
      activeParamIds: bothParams,
    });
    await runWith(tx);

    expect(tx.ramAssessment.update.mock.calls[0][0].data).toMatchObject({
      businessRiskScore: 1.5,
      controlRiskScore: 4.5,
      businessRiskLevel: "LOW",
      controlRiskLevel: "HIGH",
      riskCategory: "HIGH",
      auditFrequency: 12,
      businessRiskTrend: null,
      controlRiskTrend: null,
      trendComparedToYear: null,
      status: "COMPUTED",
    });
  });

  it("compares only with the latest approved assessment of an earlier year", async () => {
    const tx = assessmentTx({
      scores: lowBusinessHighControl,
      activeParamIds: bothParams,
      previous: {
        assessmentYear: "2024-25",
        businessRiskScore: 2,
        controlRiskScore: 4.5,
        repeatUpliftApplied: false,
        scores: [],
      },
    });
    await runWith(tx);

    expect(tx.ramAssessment.findFirst.mock.calls[1][0]).toMatchObject({
      where: {
        tenantId: expect.any(String),
        branchId: BRANCH_A,
        status: "APPROVED",
        assessmentYear: { lt: "2026-27" },
      },
      orderBy: { assessmentYear: "desc" },
    });
    expect(tx.ramAssessment.update.mock.calls[0][0].data).toMatchObject({
      businessRiskTrend: "DECREASING",
      controlRiskTrend: "STABLE",
      trendComparedToYear: "2024-25",
    });
  });

  it("works out the earlier scores for an assessment approved before the matrix", async () => {
    const tx = assessmentTx({
      scores: lowBusinessHighControl,
      activeParamIds: bothParams,
      previous: {
        assessmentYear: "2025-26",
        businessRiskScore: null,
        controlRiskScore: null,
        repeatUpliftApplied: true,
        scores: [
          scoreRow(PARAM_A, "BR-01", 1.5, 0.5),
          scoreRow(PARAM_B, "CR-01", 2, 0.5), // 3.0 with the repeat uplift
        ],
      },
    });
    await runWith(tx);

    expect(tx.ramAssessment.update.mock.calls[0][0].data).toMatchObject({
      businessRiskTrend: "STABLE",
      controlRiskTrend: "INCREASING",
      trendComparedToYear: "2025-26",
    });
  });

  it("has no trend when the earlier scores cannot be worked out", async () => {
    const tx = assessmentTx({
      scores: lowBusinessHighControl,
      activeParamIds: bothParams,
      previous: {
        assessmentYear: "2025-26",
        businessRiskScore: null,
        controlRiskScore: null,
        repeatUpliftApplied: false,
        scores: [],
      },
    });
    const result = await runWith(tx);

    expect(result.success).toBe(true);
    expect(tx.ramAssessment.update.mock.calls[0][0].data).toMatchObject({
      businessRiskTrend: null,
      controlRiskTrend: null,
      trendComparedToYear: null,
    });
  });

  it("refuses when the bank has no active control risk parameter", async () => {
    const tx = assessmentTx({
      scores: [scoreRow(PARAM_A, "BR-01", 3, 1)],
      activeParamIds: [PARAM_A],
    });
    const result = await runWith(tx);

    expect(result).toEqual({
      success: false,
      error:
        "The risk matrix needs at least one active control risk parameter.",
    });
    expect(tx.ramAssessment.update).not.toHaveBeenCalled();
  });
});
