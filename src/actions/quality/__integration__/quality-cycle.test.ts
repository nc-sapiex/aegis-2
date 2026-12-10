import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  integrationOwner,
  withFixtures,
} from "../../../../tests/integration/harness";
import { flattenFramework } from "@/lib/qa-framework";

/**
 * QA cycle end to end against a real database with RLS: open a cycle (the
 * framework is snapshotted), rate criteria, raise an improvement action (the
 * owner's bell row commits in the same transaction), complete the cycle, and
 * confirm another tenant cannot read it. The quality flag is switched on
 * through tenant.settings.features, the SaaS path of getFeatureFlags.
 */

async function enableQuality(tenantId: string) {
  await withFixtures(() =>
    integrationOwner.tenant.update({
      where: { id: tenantId },
      data: { settings: { features: ["quality"] } },
    }),
  );
}

describe("quality management cycle", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("refuses every write while the quality flag is off", async () => {
    const tenant = await createTenant("Flag Off Bank");
    const cae = await createUser(tenant.id, ["CAE"]);
    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );
    const { createQaCycle } = await import("../create-cycle");

    const result = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });

    expect(result).toEqual({
      success: false,
      error: "Quality management is not enabled.",
    });
    expect(
      await integrationOwner.qaAssessmentCycle.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
  });

  it("opens, rates, remediates and completes a cycle, isolated by tenant", async () => {
    const tenant = await createTenant("Quality Bank");
    const other = await createTenant("Other Bank");
    await enableQuality(tenant.id);
    await enableQuality(other.id);
    const cae = await createUser(tenant.id, ["CAE"]);
    const owner = await createUser(tenant.id, ["AUDIT_MANAGER"]);
    const outsider = await createUser(other.id, ["CAE"]);

    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );
    const { createQaCycle } = await import("../create-cycle");
    const { rateQaCriterion } = await import("../rate-criterion");
    const { completeQaCycle } = await import("../complete-cycle");
    const { createQaImprovementAction } = await import("../create-action");

    // Open: one row per framework criterion.
    const opened = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(opened.success).toBe(true);
    if (!opened.success) return;
    const cycleId = opened.data.id;
    const rows = await integrationOwner.qaSelfAssessment.findMany({
      where: { tenantId: tenant.id, cycleId },
      select: { id: true, criterionCode: true },
    });
    expect(rows).toHaveLength(flattenFramework().length);

    // A second internal cycle for the same year is refused.
    const dup = await createQaCycle({
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
    });
    expect(dup.success).toBe(false);

    // Rate one criterion as a gap.
    const [gapRow, ...restRows] = rows;
    const rated = await rateQaCriterion({
      assessmentId: gapRow.id,
      rating: "DOES_NOT_CONFORM",
      evidence: "ACB minutes FY 2025-26",
      remarks: "No external quality assessment in the last five years",
    });
    expect(rated).toEqual({
      success: true,
      data: { id: gapRow.id, gapIdentified: true },
    });

    // Completion is refused while criteria remain unrated.
    const early = await completeQaCycle({ cycleId });
    expect(early.success).toBe(false);

    // Raise an action; the owner's bell row commits with it.
    const action = await createQaImprovementAction({
      assessmentId: gapRow.id,
      title: "Commission an external quality assessment",
      ownerId: owner.id,
      targetDate: "2026-03-31",
    });
    expect(action.success).toBe(true);
    expect(
      await integrationOwner.inAppNotification.count({
        where: { tenantId: tenant.id, recipientId: owner.id },
      }),
    ).toBe(1);

    // An owner from another tenant is refused.
    const foreignOwner = await createQaImprovementAction({
      assessmentId: gapRow.id,
      title: "Should not be created",
      ownerId: outsider.id,
      targetDate: "2026-03-31",
    });
    expect(foreignOwner).toEqual({
      success: false,
      error: "Choose an active owner who can open Quality management.",
    });

    // Rate the rest and complete.
    for (const row of restRows) {
      const r = await rateQaCriterion({
        assessmentId: row.id,
        rating: "CONFORMS",
        evidence: "Reviewed",
      });
      expect(r.success).toBe(true);
    }
    const done = await completeQaCycle({ cycleId });
    expect(done).toEqual({
      success: true,
      data: { overallRating: "PARTIALLY_CONFORMS" },
    });

    // Ratings are frozen after completion.
    const frozen = await rateQaCriterion({
      assessmentId: gapRow.id,
      rating: "CONFORMS",
      evidence: "x",
    });
    expect(frozen.success).toBe(false);

    // The DAL reads it back for this tenant and not for the other.
    const { getQaCycleDetail, loadIaKpiInputs } =
      await import("@/data-access/quality");
    const detail = await getQaCycleDetail(tenant.id, cycleId, new Date());
    expect(detail?.status).toBe("COMPLETED");
    expect(detail?.gaps).toHaveLength(1);
    expect(detail?.actions).toHaveLength(1);
    expect(await getQaCycleDetail(other.id, cycleId, new Date())).toBeNull();

    // KPI inputs load for the year without error (no audit data yet).
    const inputs = await loadIaKpiInputs(tenant.id, 2025, new Date());
    expect(inputs.engagements).toEqual([]);
  });
});
