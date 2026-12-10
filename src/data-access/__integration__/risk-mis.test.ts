import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  integrationOwner,
  createTenant,
  createUser,
  fakeSession,
  resetDatabase,
  withFixtures,
} from "../../../tests/integration/harness";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import {
  getHousekeepingSummary,
  getHousekeepingThresholdTable,
  upsertHousekeepingReadings,
  upsertHousekeepingThreshold,
} from "@/data-access/housekeeping";
import { getRiskMisView, saveRegulatoryMetrics } from "@/data-access/risk-mis";
import { assembleInspectionPack } from "@/data-access/inspection-pack";

/**
 * Risk MIS end to end against the database, under RLS as aegis_app:
 * housekeeping readings → RAG summary, quarterly risk inputs → dashboards,
 * and the RBI inspection pack with its nine components.
 */

let tenantId: string;
let otherTenantId: string;
let branchA: string;
let branchB: string;
let session: ReturnType<typeof fakeSession>;

const FY = 2026;
const AS_OF = new Date(2026, 11, 9);

beforeAll(async () => {
  await resetDatabase();
  tenantId = (await createTenant("Risk MIS Bank")).id;
  otherTenantId = (await createTenant("Other Bank")).id;
  const user = await createUser(tenantId, ["CAE"]);
  session = fakeSession({ id: user.id, tenantId, roles: ["CAE"] });
  await withFixtures(async () => {
    await integrationOwner.tenant.update({
      where: { id: tenantId },
      data: { settings: { features: ["risk_mis"] } },
    });
    branchA = (
      await integrationOwner.branch.create({
        data: {
          tenantId,
          code: "001",
          name: "Main",
          city: "Pune",
          state: "MH",
        },
      })
    ).id;
    branchB = (
      await integrationOwner.branch.create({
        data: {
          tenantId,
          code: "002",
          name: "Camp",
          city: "Pune",
          state: "MH",
        },
      })
    ).id;
    await integrationOwner.branch.create({
      data: {
        tenantId: otherTenantId,
        code: "001",
        name: "Elsewhere",
        city: "Nagpur",
        state: "MH",
      },
    });
    const plan = await integrationOwner.auditPlan.create({
      data: { tenantId, year: FY, quarter: "Q1_APR_JUN" },
    });
    await integrationOwner.auditEngagement.create({
      data: {
        tenantId,
        auditPlanId: plan.id,
        branchId: branchA,
        status: "COMPLETED",
        auditType: "RBIA",
        scheduledStartDate: new Date(2026, 4, 1),
        completionDate: new Date(2026, 4, 20),
      },
    });
    await integrationOwner.auditEngagement.create({
      data: {
        tenantId,
        auditPlanId: plan.id,
        branchId: branchB,
        status: "PLANNED",
        auditType: "RBIA",
        scheduledStartDate: new Date(2026, 5, 1),
      },
    });
  });
});

afterAll(async () => integrationOwner.$disconnect());

describe("housekeeping", () => {
  it("records readings and summarises them with RAG and escalation", async () => {
    await withAuditedMutation(
      userActor(session),
      "housekeeping_metric.recorded",
      (tx) =>
        upsertHousekeepingReadings(tx, tenantId, [
          {
            branchId: branchA,
            metricType: "INTER_BRANCH",
            period: "2026-11",
            count: 60,
            amount: 250000,
            ageDays: 120,
            remarks: "HO entries",
          },
          {
            branchId: branchB,
            metricType: "SUSPENSE",
            period: "2026-11",
            count: 2,
            amount: 5000,
            ageDays: 10,
            remarks: null,
          },
        ]),
    );
    const summary = await getHousekeepingSummary(tenantId, "2026-11");
    expect(summary.rows.map((r) => [r.branch.code, r.rag])).toEqual([
      ["001", "RED"],
      ["002", "GREEN"],
    ]);
    expect(summary.rows[0].escalations).toEqual(["INTER_BRANCH"]);
    expect(summary.healthPercent).toBe(50);
  });

  it("re-recording the same branch/metric/month updates in place", async () => {
    await withAuditedMutation(
      userActor(session),
      "housekeeping_metric.recorded",
      (tx) =>
        upsertHousekeepingReadings(tx, tenantId, [
          {
            branchId: branchA,
            metricType: "INTER_BRANCH",
            period: "2026-11",
            count: 3,
            amount: 1000,
            ageDays: 5,
            remarks: null,
          },
        ]),
    );
    const rows = await integrationOwner.housekeepingMetric.count({
      where: { tenantId, branchId: branchA, period: "2026-11" },
    });
    expect(rows).toBe(1);
    const summary = await getHousekeepingSummary(tenantId, "2026-11");
    expect(summary.rows.every((r) => r.rag === "GREEN")).toBe(true);
  });

  it("applies the bank's own threshold", async () => {
    await withAuditedMutation(
      userActor(session),
      "housekeeping_threshold.updated",
      (tx) =>
        upsertHousekeepingThreshold(tx, tenantId, session.user.id, {
          metricType: "SUSPENSE",
          measure: "COUNT",
          amber: 1,
          red: 2,
        }),
    );
    const table = await getHousekeepingThresholdTable(tenantId);
    expect(table.SUSPENSE.COUNT).toEqual({ amber: 1, red: 2 });
    const summary = await getHousekeepingSummary(tenantId, "2026-11");
    const camp = summary.rows.find((r) => r.branch.code === "002")!;
    expect(camp.rag).toBe("RED");
  });

  it("refuses a branch from another tenant", async () => {
    const foreign = await integrationOwner.branch.findFirstOrThrow({
      where: { tenantId: otherTenantId },
    });
    await expect(
      withAuditedMutation(
        userActor(session),
        "housekeeping_metric.recorded",
        (tx) =>
          upsertHousekeepingReadings(tx, tenantId, [
            {
              branchId: foreign.id,
              metricType: "CLEARING",
              period: "2026-11",
              count: 1,
              amount: null,
              ageDays: null,
              remarks: null,
            },
          ]),
      ),
    ).rejects.toThrow(/Branch not found/);
  });

  it("another tenant sees none of it", async () => {
    const summary = await getHousekeepingSummary(otherTenantId, "2026-11");
    expect(summary.rows.every((r) => r.rag === null)).toBe(true);
  });
});

describe("RMC/Board risk MIS", () => {
  const quarter = { fiscalYear: FY, quarter: "Q3_OCT_DEC" as const };

  it("stores quarterly inputs and evaluates CRAR against the tier minimum", async () => {
    await withAuditedMutation(
      userActor(session),
      "regulatory_metric.recorded",
      (tx) =>
        saveRegulatoryMetrics(tx, tenantId, session.user.id, quarter, [
          { metricKey: "CRAR_PCT", value: 8.5, remarks: "Provisional" },
          { metricKey: "NNPA_PCT", value: 3, remarks: null },
        ]),
    );
    const view = await getRiskMisView(tenantId, quarter);
    expect(view.tier).toBe("TIER_1");
    expect(view.values).toMatchObject({ CRAR_PCT: 8.5, NNPA_PCT: 3 });
    const capital = view.dashboards.find((d) => d.id === "CAPITAL")!;
    expect(capital).toMatchObject({ rag: "RED", breaches: 1 });
    expect(view.remarks.CRAR_PCT).toBe("Provisional");
  });

  it("a null value clears the figure", async () => {
    const res = await withAuditedMutation(
      userActor(session),
      "regulatory_metric.recorded",
      (tx) =>
        saveRegulatoryMetrics(tx, tenantId, session.user.id, quarter, [
          { metricKey: "NNPA_PCT", value: null, remarks: null },
        ]),
    );
    expect(res).toEqual({ saved: 0, cleared: 1 });
    const view = await getRiskMisView(tenantId, quarter);
    expect(view.values.NNPA_PCT).toBeUndefined();
  });
});

describe("RBI inspection support pack", () => {
  it("assembles all nine components, marking unbuilt sources not enabled", async () => {
    const pack = await assembleInspectionPack(tenantId, FY, AS_OF);
    expect(pack.bankName).toBe("Risk MIS Bank");
    expect(pack.components.map((c) => [c.def.order, c.status])).toEqual([
      [1, "READY"],
      [2, "READY"],
      [3, "NOT_ENABLED"],
      [4, "NOT_ENABLED"],
      [5, "NOT_ENABLED"],
      [6, "NOT_ENABLED"],
      [7, "READY"],
      [8, "NOT_ENABLED"],
      [9, "NOT_ENABLED"],
    ]);

    const plan = pack.components[0];
    const byType = plan.sections.find(
      (s) => s.kind === "table" && s.title.startsWith("Planned vs completed"),
    );
    expect(byType && byType.kind === "table" && byType.rows[0]).toMatchObject({
      type: "RBIA",
      planned: 2,
      completed: 1,
    });

    const hk = pack.components[6];
    const facts = hk.sections.find((s) => s.kind === "facts");
    expect(facts && facts.kind === "facts" && facts.title).toMatch(/Nov 2026/);
  });

  it("drops the housekeeping component to not enabled when the flag is off", async () => {
    await withFixtures(() =>
      integrationOwner.tenant.update({
        where: { id: tenantId },
        data: { settings: { features: [] } },
      }),
    );
    const pack = await assembleInspectionPack(tenantId, FY, AS_OF);
    expect(pack.components[6].status).toBe("NOT_ENABLED");
  });
});
