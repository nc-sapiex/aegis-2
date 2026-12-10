import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn(() => ({ kind: "user" })),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotification: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { createRisk, updateRisk } from "../risks";
import { recordKriValue, createKri } from "../kris";
import { linkRiskToEngagement } from "../linkages";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import {
  ENGAGEMENT_A,
  TENANT_A,
  USER_B,
  fakeDb,
  fakeSession,
} from "@/test/factories";

const ENTITY = "51515151-5151-4151-8151-515151515151";
const RISK = "61616161-6161-4161-8161-616161616161";
const KRI = "71717171-7171-4171-8171-717171717171";

function runWith(db: ReturnType<typeof fakeDb>) {
  vi.mocked(withAuditedMutation).mockImplementation(
    async (_actor, _action, fn) => fn(db),
  );
}

const VALID_RISK = {
  entityId: ENTITY,
  riskStatement: "Inadequate KYC due diligence leading to regulatory penalty",
  riskCategory: "COMPLIANCE" as const,
  likelihood: 4,
  impact: 4,
  controlEffectiveness: "WEAK" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles: ["RISK_HEAD"] }) as never,
  );
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
});

describe("createRisk", () => {
  it("refuses a role without risk_register:manage", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["AUDITOR"] }) as never,
    );
    const result = await createRisk(VALID_RISK);
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses when the module flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const result = await createRisk(VALID_RISK);
    expect(result).toEqual({
      success: false,
      error: "The risk register module is not enabled for this bank.",
    });
    expect(isFeatureEnabled).toHaveBeenCalledWith(TENANT_A, "risk_register");
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("rejects an off-scale likelihood", async () => {
    const result = await createRisk({ ...VALID_RISK, likelihood: 6 });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("computes and stores the three scores", async () => {
    const create = vi.fn().mockResolvedValue({ id: RISK });
    const db = fakeDb({
      auditUniverseEntity: {
        findFirst: vi.fn().mockResolvedValue({ id: ENTITY }),
      },
      riskRegister: { create },
    });
    runWith(db);

    const result = await createRisk(VALID_RISK);

    expect(result).toEqual({ success: true, data: { id: RISK } });
    expect(withAuditedMutation).toHaveBeenCalledWith(
      expect.anything(),
      "risk.created",
      expect.any(Function),
    );
    expect(db.auditUniverseEntity.findFirst).toHaveBeenCalledWith({
      where: { id: ENTITY, tenantId: TENANT_A },
      select: { id: true },
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      inherentScore: 4,
      controlScore: 0.85,
      residualScore: 3.4,
    });
  });

  it("refuses an entity outside the tenant", async () => {
    runWith(
      fakeDb({
        auditUniverseEntity: { findFirst: vi.fn().mockResolvedValue(null) },
        riskRegister: { create: vi.fn() },
      }),
    );
    const result = await createRisk(VALID_RISK);
    expect(result).toEqual({
      success: false,
      error: "Auditable entity not found",
    });
  });
});

describe("updateRisk", () => {
  it("recomputes scores from merged inputs", async () => {
    const update = vi.fn().mockResolvedValue({ id: RISK, residualScore: 2 });
    runWith(
      fakeDb({
        riskRegister: {
          findFirst: vi.fn().mockResolvedValue({
            id: RISK,
            likelihood: 5,
            impact: 5,
            controlEffectiveness: "WEAK",
          }),
          update,
        },
      }),
    );

    const result = await updateRisk({
      riskId: RISK,
      controlEffectiveness: "STRONG",
    });

    expect(result).toEqual({
      success: true,
      data: { id: RISK, residualScore: 2 },
    });
    expect(update.mock.calls[0][0].data).toMatchObject({
      likelihood: 5,
      impact: 5,
      controlEffectiveness: "STRONG",
      inherentScore: 5,
      controlScore: 0.4,
      residualScore: 2,
    });
  });
});

describe("KRIs", () => {
  function kriDb(previous: string, ownerId: string | null) {
    return fakeDb({
      keyRiskIndicator: {
        findFirst: vi.fn().mockResolvedValue({
          id: KRI,
          name: "Gross NPA %",
          unit: "%",
          thresholdLow: 5,
          thresholdHigh: 8,
          direction: "HIGHER_IS_WORSE",
          breachStatus: previous,
          riskRegister: { id: RISK, riskOwnerId: ownerId },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    });
  }

  it("notifies the risk owner on a move into breach", async () => {
    const db = kriDb("WARNING", USER_B);
    runWith(db);

    const result = await recordKriValue({ kriId: KRI, value: 9.2 });

    expect(result).toEqual({
      success: true,
      data: { breachStatus: "BREACH", newBreach: true },
    });
    expect(db.keyRiskIndicator.update.mock.calls[0][0].data).toMatchObject({
      currentValue: 9.2,
      breachStatus: "BREACH",
    });
    expect(createInAppNotification).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        tenantId: TENANT_A,
        recipientId: USER_B,
        type: "kri.breached",
        href: `/risk-register/${RISK}`,
      }),
    );
  });

  it("does not re-notify a KRI already in breach", async () => {
    runWith(kriDb("BREACH", USER_B));
    const result = await recordKriValue({ kriId: KRI, value: 10 });
    expect(result.success && result.data.newBreach).toBe(false);
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it("skips the notification when the risk has no owner", async () => {
    runWith(kriDb("NORMAL", null));
    await recordKriValue({ kriId: KRI, value: 10 });
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it("rejects an inverted threshold band before writing", async () => {
    const result = await createKri({
      riskId: RISK,
      name: "Gross NPA %",
      direction: "HIGHER_IS_WORSE",
      frequency: "MONTHLY",
      thresholdLow: 8,
      thresholdHigh: 5,
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});

describe("linkRiskToEngagement", () => {
  const input = {
    riskId: RISK,
    engagementId: ENGAGEMENT_A,
    thematicArea: "COMPLIANCE" as const,
    linkageType: "THEMATIC" as const,
  };

  function linkDb(opts: { duplicate?: boolean; status?: string }) {
    return fakeDb({
      riskRegister: {
        findFirst: vi.fn().mockResolvedValue({
          id: RISK,
          entityId: ENTITY,
          lastAuditedAt: null,
        }),
        update: vi.fn(),
      },
      auditEngagement: {
        findFirst: vi.fn().mockResolvedValue({
          id: ENGAGEMENT_A,
          status: opts.status ?? "IN_PROGRESS",
          actualEndDate: new Date("2026-10-31T00:00:00.000Z"),
          completionDate: null,
        }),
      },
      riskAuditLinkage: {
        findFirst: vi
          .fn()
          .mockResolvedValue(opts.duplicate ? { id: "dup" } : null),
        create: vi.fn().mockResolvedValue({ id: "link-1" }),
      },
    });
  }

  it("refuses a duplicate link", async () => {
    const db = linkDb({ duplicate: true });
    runWith(db);
    const result = await linkRiskToEngagement(input);
    expect(result).toEqual({
      success: false,
      error: "This risk is already linked to that engagement",
    });
    expect(db.riskAuditLinkage.create).not.toHaveBeenCalled();
  });

  it("moves last-audited forward when the engagement is completed", async () => {
    const db = linkDb({ status: "COMPLETED" });
    runWith(db);
    const result = await linkRiskToEngagement(input);
    expect(result).toEqual({ success: true, data: { id: "link-1" } });
    expect(db.riskAuditLinkage.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      entityId: ENTITY,
      riskRegisterId: RISK,
    });
    expect(db.riskRegister.update).toHaveBeenCalledWith({
      where: { id: RISK },
      data: { lastAuditedAt: new Date("2026-10-31T00:00:00.000Z") },
    });
  });

  it("leaves last-audited alone for an engagement still in progress", async () => {
    const db = linkDb({});
    runWith(db);
    await linkRiskToEngagement(input);
    expect(db.riskRegister.update).not.toHaveBeenCalled();
  });
});
