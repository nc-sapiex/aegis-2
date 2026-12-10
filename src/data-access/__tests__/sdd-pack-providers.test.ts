import { describe, it, expect, vi } from "vitest";

vi.mock("@/data-access/prisma", () => ({ prismaForTenant: vi.fn() }));

import {
  SDD_AGENDA_SECTION_PROVIDERS,
  SDD_INSPECTION_PROVIDERS,
  registerSddInspectionProviders,
} from "../sdd-pack-providers";
import { getInspectionComponentProviders } from "../inspection-pack-registry";
import { AGENDA_SECTION_PROVIDERS } from "../governance-agenda";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { INSPECTION_COMPONENTS, planComponent } from "@/lib/inspection-pack";

describe("SDD pack providers", () => {
  it("registers each inspection component behind its module flag", () => {
    expect(
      SDD_INSPECTION_PROVIDERS.map((p) => [p.componentId, p.requiredFlag]),
    ).toEqual([
      ["IRAC_DEVIATIONS", MODULE_FLAGS.irac],
      ["RBI_FOLLOW_UP", MODULE_FLAGS.regulatoryHub],
      ["CONCURRENT_AUDIT", MODULE_FLAGS.concurrentAudit],
      ["SERIOUS_FINDINGS", MODULE_FLAGS.issues],
    ]);
    registerSddInspectionProviders();
    for (const p of SDD_INSPECTION_PROVIDERS) {
      expect(
        getInspectionComponentProviders(p.componentId).map((r) => r.id),
      ).toContain(p.id);
    }
  });

  it("is not loaded while the module flag is off", () => {
    const provider = SDD_INSPECTION_PROVIDERS[0];
    const def = INSPECTION_COMPONENTS.find(
      (c) => c.id === provider.componentId,
    )!;
    const availability = [
      { requiredFlag: provider.requiredFlag, priority: provider.priority },
    ];
    expect(planComponent(def, availability, new Set<string>()).status).toBe(
      "NOT_ENABLED",
    );
    expect(
      planComponent(def, availability, new Set([MODULE_FLAGS.irac])),
    ).toEqual({
      status: "LOAD",
      providerIndex: 0,
    });
  });

  it("fills every external ACB agenda section", () => {
    for (const key of [
      "irac_deviations",
      "regulatory_observations",
      "concurrent_escalations",
      "data_exceptions",
    ] as const) {
      expect(AGENDA_SECTION_PROVIDERS[key]).toBe(
        SDD_AGENDA_SECTION_PROVIDERS[key],
      );
    }
  });
});
