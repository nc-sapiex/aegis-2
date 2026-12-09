import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getAnomalyInputs,
  getBranchRiskFeatures,
  getObservationCorpus,
} from "@/data-access/ai-insights";
import { createSeededRng, detectAnomalies } from "@/lib/anomaly-engine";
import { buildSmartSuggestions } from "@/lib/smart-suggestion-engine";
import {
  integrationOwner,
  createTenant,
  createUser,
  resetDatabase,
  withFixtures,
} from "../../../tests/integration/harness";

const AS_OF = new Date("2026-12-09T00:00:00Z");

let tenantId: string;
let otherTenantId: string;
let spikeBranchId: string;
let ratedBranchId: string;

/** Mid-month of the quarter `back` quarters before AS_OF's quarter (2026-Q4). */
function inQuarter(back: number): Date {
  const month = 9 - back * 3 + 1; // Q4 starts at month index 9
  return new Date(Date.UTC(2026, month, 15));
}

beforeAll(async () => {
  await resetDatabase();
  await withFixtures(async () => {
    tenantId = (await createTenant("Insight Bank")).id;
    otherTenantId = (await createTenant("Other Bank")).id;
    const user = await createUser(tenantId, ["CAE"]);
    const otherUser = await createUser(otherTenantId, ["CAE"]);

    const mod = await integrationOwner.auditModule.create({
      data: {
        tenantId,
        code: "CSH",
        name: "Cash",
        domain: "CASH",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
    });
    const otherMod = await integrationOwner.auditModule.create({
      data: {
        tenantId: otherTenantId,
        code: "CSH",
        name: "Cash",
        domain: "CASH",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
    });
    const circular = await integrationOwner.rbiCircular.create({
      data: {
        circularNumber: `RBI/TEST/${Date.now()}`,
        title: "Cash management in UCBs",
        issuedDate: new Date("2024-04-01T00:00:00Z"),
      },
    });

    const branches = [];
    for (let i = 0; i < 6; i++) {
      branches.push(
        await integrationOwner.branch.create({
          data: {
            tenantId,
            name: `Branch ${i}`,
            code: `B0${i}`,
            city: "Pune",
            state: "MH",
          },
        }),
      );
    }
    spikeBranchId = branches[5].id;
    ratedBranchId = branches[0].id;

    // Steady history: one HIGH observation per quarter per branch, and the
    // spike branch jumps to six HIGH observations this quarter.
    for (const b of branches) {
      for (let q = 7; q >= 0; q--) {
        const n = b.id === spikeBranchId && q === 0 ? 6 : 1;
        for (let k = 0; k < n; k++) {
          await integrationOwner.observation.create({
            data: {
              tenantId,
              title: "Cash retention limit exceeded",
              description: "Cash held above the retention limit",
              recommendation: "Remit excess cash the same day",
              severity: "HIGH",
              status: "CLOSED",
              pertainsTo: "OPERATIONS",
              moduleId: mod.id,
              branchId: b.id,
              createdById: user.id,
              createdAt: inQuarter(q),
            },
          });
        }
      }
    }

    // A draft (excluded from the corpus) with a circular-linked closed peer.
    await integrationOwner.observation.create({
      data: {
        tenantId,
        title: "Draft only",
        description: "Not yet submitted",
        recommendation: "n/a",
        severity: "LOW",
        status: "DRAFT",
        pertainsTo: "OPERATIONS",
        moduleId: mod.id,
        branchId: ratedBranchId,
        createdById: user.id,
      },
    });
    const prior = await integrationOwner.observation.create({
      data: {
        tenantId,
        title: "Cash retention limit breached again",
        description: "Retention limit exceeded on several days",
        recommendation: "Remit excess cash to the currency chest",
        severity: "CRITICAL",
        status: "CLOSED",
        pertainsTo: "OPERATIONS",
        moduleId: mod.id,
        branchId: ratedBranchId,
        createdById: user.id,
        createdAt: inQuarter(1),
      },
    });
    await integrationOwner.observationRbiCircular.create({
      data: { observationId: prior.id, rbiCircularId: circular.id },
    });
    const repeat = await integrationOwner.observation.create({
      data: {
        tenantId,
        title: "Cash retention limit breached a third time",
        description: "Repeat of the earlier finding",
        recommendation: "Escalate to the zonal office",
        severity: "CRITICAL",
        status: "ISSUED",
        pertainsTo: "OPERATIONS",
        moduleId: mod.id,
        branchId: ratedBranchId,
        createdById: user.id,
        repeatOfId: prior.id,
        createdAt: inQuarter(0),
      },
    });
    // Overdue and still open.
    await integrationOwner.complianceItem.create({
      data: {
        tenantId,
        observationId: repeat.id,
        branchId: ratedBranchId,
        status: "OPEN",
        dueDate: new Date("2026-10-01T00:00:00Z"),
      },
    });

    const plan = await integrationOwner.auditPlan.create({
      data: { tenantId, year: 2026, quarter: "Q1_APR_JUN" },
    });
    const engagement = await integrationOwner.auditEngagement.create({
      data: {
        tenantId,
        auditPlanId: plan.id,
        branchId: ratedBranchId,
        status: "COMPLETED",
      },
    });
    await integrationOwner.branchRbiaScore.create({
      data: {
        tenantId,
        engagementId: engagement.id,
        branchId: ratedBranchId,
        compositeScore: 0.55,
        ratingBand: "MODERATE",
        moduleScores: {},
        scoringTreeSnapshot: {},
        frozenAt: new Date("2026-06-30T00:00:00Z"),
      },
    });
    await integrationOwner.cashCheck.create({
      data: {
        tenantId,
        engagementId: engagement.id,
        cashInHand: 100000,
        bookBalance: 125000,
        difference: -25000,
        createdAt: inQuarter(0),
      },
    });
    await integrationOwner.ramAssessment.create({
      data: {
        tenantId,
        branchId: ratedBranchId,
        assessmentYear: "2026-27",
        compositeScore: 3.8,
      },
    });

    // Another tenant's observation must never appear.
    const otherBranch = await integrationOwner.branch.create({
      data: {
        tenantId: otherTenantId,
        name: "Elsewhere",
        code: "X01",
        city: "Nashik",
        state: "MH",
      },
    });
    await integrationOwner.observation.create({
      data: {
        tenantId: otherTenantId,
        title: "Cash retention limit exceeded elsewhere",
        description: "Other tenant",
        recommendation: "Other tenant",
        severity: "LOW",
        status: "CLOSED",
        pertainsTo: "OPERATIONS",
        moduleId: otherMod.id,
        branchId: otherBranch.id,
        createdById: otherUser.id,
      },
    });
  });
});

afterAll(async () => integrationOwner.$disconnect());

describe("ai-insights DAL", () => {
  it("builds a tenant-scoped corpus without drafts, with circulars", async () => {
    const corpus = await getObservationCorpus(tenantId, {
      recentSince: new Date("2026-01-01T00:00:00Z"),
    });
    expect(corpus.some((o) => o.title === "Draft only")).toBe(false);
    expect(corpus.some((o) => o.title.includes("elsewhere"))).toBe(false);
    const prior = corpus.find((o) => o.title.includes("breached again"))!;
    expect(prior.circulars[0].title).toBe("Cash management in UCBs");

    const s = buildSmartSuggestions({
      title: "Cash retention limit breached",
      description: "Retention limit exceeded",
      corpus,
    });
    expect(s.similar.length).toBe(5);
    expect(s.similar[0].title).toContain("breached");
    expect(s.circulars[0].title).toBe("Cash management in UCBs");
  });

  it("derives branch-risk features from frozen scores, repeats, overdue items and RAM", async () => {
    const rows = await getBranchRiskFeatures(tenantId, AS_OF);
    expect(rows).toHaveLength(6);
    const rated = rows.find((r) => r.branchId === ratedBranchId)!;
    expect(rated.priorRating).toBe("MODERATE");
    expect(rated.repeatFindings).toBe(1);
    expect(rated.overdueCompliance).toBe(1);
    expect(rated.ramComposite).toBeCloseTo(3.8, 5);
  });

  it("feeds the anomaly engine so the spiking branch ranks first", async () => {
    const inputs = await getAnomalyInputs(tenantId, AS_OF);
    const spike = inputs.series.find(
      (s) =>
        s.branchId === spikeBranchId &&
        s.metric === "observations_high_critical",
    )!;
    expect(spike.points).toHaveLength(8);
    expect(spike.points.at(-1)).toEqual({ period: "2026-Q4", value: 6 });
    expect(
      inputs.series.some(
        (s) => s.branchId === ratedBranchId && s.metric === "cash_difference",
      ),
    ).toBe(true);

    // Six branches: below forestMinRows, so only robust-z detectors run.
    const anomalies = detectAnomalies(inputs, createSeededRng(1));
    expect(anomalies[0].branchId).toBe(spikeBranchId);
    const hit = anomalies.find(
      (a) =>
        a.branchId === spikeBranchId &&
        a.metric === "observations_high_critical",
    )!;
    expect(hit.methods).toContain("temporal");
    expect(hit.period).toBe("2026-Q4");
  });
});
