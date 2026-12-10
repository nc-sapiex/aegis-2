import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn(() => ({ kind: "user" })),
}));
vi.mock("@/data-access/in-app-notifications", () => ({
  createInAppNotifications: vi.fn(),
}));
vi.mock("@/data-access/housekeeping", () => ({
  getHousekeepingBranches: vi.fn(),
  getHousekeepingThresholdTable: vi.fn(),
  upsertHousekeepingReadings: vi.fn(async (_tx, _t, rows) => rows.length),
  upsertHousekeepingThreshold: vi.fn(),
  deleteHousekeepingThreshold: vi.fn(),
}));
vi.mock("@/data-access/risk-mis", () => ({
  saveRegulatoryMetrics: vi.fn(async () => ({ saved: 2, cleared: 1 })),
}));

import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import {
  getHousekeepingBranches,
  getHousekeepingThresholdTable,
  upsertHousekeepingReadings,
} from "@/data-access/housekeeping";
import { saveRegulatoryMetrics as saveRows } from "@/data-access/risk-mis";
import { defaultThresholds } from "@/lib/housekeeping-engine";
import { BRANCH_A, TENANT_A, fakeDb, fakeSession } from "@/test/factories";
import {
  importHousekeepingCsv,
  saveHousekeepingReadings,
  saveHousekeepingThreshold,
} from "../housekeeping";
import { saveRegulatoryMetrics } from "../regulatory-metrics";

function runTx(tx: unknown) {
  vi.mocked(withAuditedMutation).mockImplementation((async (
    _a: unknown,
    _b: unknown,
    fn: (t: unknown) => unknown,
  ) => fn(tx)) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(getHousekeepingThresholdTable).mockResolvedValue(
    defaultThresholds(),
  );
  vi.mocked(getHousekeepingBranches).mockResolvedValue([
    { id: BRANCH_A, code: "001", name: "Main" },
  ]);
});

describe("saveRegulatoryMetrics", () => {
  it("refuses without risk_mis:manage", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CEO"] }) as never,
    );
    const res = await saveRegulatoryMetrics({
      quarter: "2026-Q3",
      entries: [{ metricKey: "CRAR_PCT", value: 12 }],
    });
    expect(res.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses when the module flag is off", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["RISK_HEAD"] }) as never,
    );
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const res = await saveRegulatoryMetrics({
      quarter: "2026-Q3",
      entries: [{ metricKey: "CRAR_PCT", value: 12 }],
    });
    expect(res).toMatchObject({ success: false, error: /not enabled/ });
  });

  it("rejects unknown keys and out-of-range values", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["RISK_HEAD"] }) as never,
    );
    expect(
      await saveRegulatoryMetrics({
        quarter: "2026-Q3",
        entries: [{ metricKey: "NOPE", value: 1 }],
      }),
    ).toMatchObject({ success: false });
    expect(
      await saveRegulatoryMetrics({
        quarter: "2026-Q3",
        entries: [{ metricKey: "FRAUD_CASES", value: 1.5 }],
      }),
    ).toMatchObject({ success: false, error: /whole/ });
    expect(saveRows).not.toHaveBeenCalled();
  });

  it("saves a quarter for the Risk Head", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["RISK_HEAD"] }) as never,
    );
    runTx({});
    const res = await saveRegulatoryMetrics({
      quarter: "2026-Q3",
      entries: [
        { metricKey: "CRAR_PCT", value: 12.4 },
        { metricKey: "GNPA_PCT", value: null },
      ],
    });
    expect(res).toEqual({ success: true, data: { saved: 2, cleared: 1 } });
    expect(vi.mocked(saveRows).mock.calls[0][1]).toBe(TENANT_A);
    expect(vi.mocked(saveRows).mock.calls[0][3]).toEqual({
      fiscalYear: 2026,
      quarter: "Q3_OCT_DEC",
    });
    expect(vi.mocked(withAuditedMutation).mock.calls[0][1]).toBe(
      "regulatory_metric.recorded",
    );
  });
});

describe("saveHousekeepingReadings", () => {
  const input = {
    branchId: BRANCH_A,
    period: "2026-11",
    readings: [
      { metricType: "INTER_BRANCH", count: 12, amount: 50000, ageDays: 120 },
      { metricType: "KYC_PENDING" },
    ],
  };

  it("refuses roles without housekeeping:manage", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["RISK_HEAD"] }) as never,
    );
    expect((await saveHousekeepingReadings(input)).success).toBe(false);
  });

  it("skips blank metrics, saves the rest and notifies the HIA of a new escalation", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["LEAD_AUDITOR"] }) as never,
    );
    const tx = fakeDb({
      housekeepingMetric: { findMany: vi.fn(async () => []) },
      user: { findMany: vi.fn(async () => [{ id: "cae-1" }]) },
    });
    runTx(tx);
    const res = await saveHousekeepingReadings(input);
    expect(res).toEqual({ success: true, data: { saved: 1, escalated: 1 } });
    const rows = vi.mocked(upsertHousekeepingReadings).mock.calls[0][2];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ metricType: "INTER_BRANCH", ageDays: 120 });
    const notes = vi.mocked(createInAppNotifications).mock.calls[0][1];
    expect(notes[0]).toMatchObject({
      recipientId: "cae-1",
      type: "housekeeping.escalated",
      tenantId: TENANT_A,
    });
  });

  it("does not re-notify an item that was already escalated", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    const tx = fakeDb({
      housekeepingMetric: {
        findMany: vi.fn(async () => [
          {
            tenantId: TENANT_A,
            branchId: BRANCH_A,
            metricType: "INTER_BRANCH",
            period: "2026-11",
            agingDays: 100,
          },
        ]),
      },
      user: { findMany: vi.fn(async () => [{ id: "cae-1" }]) },
    });
    runTx(tx);
    const res = await saveHousekeepingReadings(input);
    expect(res).toMatchObject({ success: true, data: { escalated: 0 } });
    expect(createInAppNotifications).not.toHaveBeenCalled();
  });

  it("rejects a measure the metric does not record", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    const res = await saveHousekeepingReadings({
      ...input,
      readings: [{ metricType: "OFF_BS_REGISTER", amount: 5 }],
    });
    expect(res).toMatchObject({ success: false, error: /does not record/ });
  });
});

describe("importHousekeepingCsv", () => {
  it("imports nothing when any row is bad, and lists the lines", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["AUDIT_MANAGER"] }) as never,
    );
    const res = await importHousekeepingCsv({
      csv: "branch_code,period,metric,count\n001,2026-11,CLEARING,2\n999,2026-11,CLEARING,1",
    });
    expect(res.success).toBe(false);
    expect(!res.success && res.lineErrors?.[0].line).toBe(3);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("imports a clean file", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["AUDIT_MANAGER"] }) as never,
    );
    runTx(
      fakeDb({
        housekeepingMetric: { findMany: vi.fn(async () => []) },
        user: { findMany: vi.fn(async () => []) },
      }),
    );
    const res = await importHousekeepingCsv({
      csv: "branch_code,period,metric,count,amount,age_days\n001,2026-11,SUSPENSE,3,25000,12",
    });
    expect(res).toEqual({ success: true, data: { imported: 1, escalated: 0 } });
  });
});

describe("saveHousekeepingThreshold", () => {
  it("rejects amber above red and inapplicable measures", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    expect(
      await saveHousekeepingThreshold({
        metricType: "SUSPENSE",
        measure: "AMOUNT",
        amber: 10,
        red: 5,
      }),
    ).toMatchObject({ success: false, error: /amber/ });
    expect(
      await saveHousekeepingThreshold({
        metricType: "OFF_BS_REGISTER",
        measure: "AGE_DAYS",
        amber: 1,
        red: 5,
      }),
    ).toMatchObject({ success: false, error: /does not use/ });
  });
});
