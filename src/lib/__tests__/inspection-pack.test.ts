import { describe, expect, it } from "vitest";
import {
  INSPECTION_COMPONENTS,
  INSPECTION_COMPONENT_IDS,
  errorComponent,
  notEnabledComponent,
  packFileStem,
  packToSheets,
  planComponent,
  sheetName,
  type InspectionPack,
} from "../inspection-pack";

const def = (id: string) => INSPECTION_COMPONENTS.find((c) => c.id === id)!;

describe("catalogue", () => {
  it("has the nine SDD p69 components in order", () => {
    expect(INSPECTION_COMPONENTS).toHaveLength(9);
    expect(INSPECTION_COMPONENTS.map((c) => c.id)).toEqual([
      ...INSPECTION_COMPONENT_IDS,
    ]);
    expect(INSPECTION_COMPONENTS.map((c) => c.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
  });
});

describe("planComponent", () => {
  const flags = new Set(["core", "risk_mis"]);

  it("loads a registered core provider", () => {
    expect(
      planComponent(
        def("ANNUAL_PLAN"),
        [{ requiredFlag: null, priority: 0 }],
        flags,
      ),
    ).toEqual({ status: "LOAD", providerIndex: 0 });
  });

  it("is not enabled when no provider is registered", () => {
    const plan = planComponent(def("IRAC_DEVIATIONS"), [], flags);
    expect(plan.status).toBe("NOT_ENABLED");
    expect(plan.status === "NOT_ENABLED" && plan.reason).toMatch(
      /Data source not enabled.*IRAC/,
    );
  });

  it("is not enabled when every provider's module flag is off", () => {
    const plan = planComponent(
      def("CONCURRENT_AUDIT"),
      [{ requiredFlag: "concurrent_audit", priority: 0 }],
      flags,
    );
    expect(plan.status === "NOT_ENABLED" && plan.reason).toMatch(
      /not turned on/,
    );
  });

  it("prefers the highest-priority enabled provider, falling back to core", () => {
    const providers = [
      { requiredFlag: null, priority: 0 },
      { requiredFlag: "issues" as const, priority: 10 },
    ];
    expect(planComponent(def("SERIOUS_FINDINGS"), providers, flags)).toEqual({
      status: "LOAD",
      providerIndex: 0,
    });
    expect(
      planComponent(
        def("SERIOUS_FINDINGS"),
        providers,
        new Set([...flags, "issues"]),
      ),
    ).toEqual({ status: "LOAD", providerIndex: 1 });
  });
});

describe("sheetName", () => {
  it("strips forbidden characters and caps at 31", () => {
    const name = sheetName(6, "Follow-up on Previous RBI Observations: [all]");
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[:\\/?*[\]]/);
    expect(name.startsWith("6. ")).toBe(true);
  });
});

describe("packToSheets", () => {
  const pack: InspectionPack = {
    bankName: "Test Co-op Bank",
    fiscalYearLabel: "2026-27",
    asOfLabel: "9 Dec 2026",
    generatedAtLabel: "9 Dec 2026 10:00",
    components: [
      {
        def: def("ANNUAL_PLAN"),
        status: "READY",
        sections: [
          {
            kind: "facts",
            title: "Coverage",
            facts: [{ label: "Branches", value: "12" }],
          },
          {
            kind: "table",
            title: "By type",
            columns: [
              { key: "type", header: "Audit type" },
              { key: "planned", header: "Planned", align: "right" },
            ],
            rows: [{ type: "RBIA", planned: 12 }],
            emptyText: "None",
          },
          {
            kind: "table",
            title: "Deviations",
            columns: [{ key: "x", header: "X" }],
            rows: [],
            emptyText: "No deviations.",
          },
        ],
      },
      notEnabledComponent(def("IRAC_DEVIATIONS"), "Data source not enabled."),
      errorComponent(def("HOUSEKEEPING")),
    ],
  };

  it("writes a contents sheet then one sheet per component", () => {
    const sheets = packToSheets(pack);
    expect(sheets.map((s) => s.name)).toEqual([
      "Contents",
      "1. Annual Internal Audit Plan S",
      "3. IRAC & Provisioning Deviatio",
      "7. Housekeeping Health Summary",
    ]);
    const contents = sheets[0].rows;
    expect(contents[0]).toEqual(["Test Co-op Bank"]);
    expect(contents.slice(5).map((r) => r[2])).toEqual([
      "Ready",
      "Data source not enabled",
      "Failed",
    ]);
  });

  it("lays out facts, tables and empty tables", () => {
    const rows = packToSheets(pack)[1].rows;
    expect(rows).toContainEqual(["Branches", "12"]);
    expect(rows).toContainEqual(["Audit type", "Planned"]);
    expect(rows).toContainEqual(["RBIA", 12]);
    expect(rows).toContainEqual(["No deviations."]);
  });

  it("puts the not-enabled reason on the sheet", () => {
    expect(packToSheets(pack)[2].rows).toContainEqual([
      "Data source not enabled.",
    ]);
  });
});

describe("packFileStem", () => {
  it("names the bundle by fiscal year and date", () => {
    expect(packFileStem(2026, "2026-12-09T04:00:00.000Z")).toBe(
      "rbi-inspection-pack-fy2026-27-2026-12-09",
    );
  });
});
