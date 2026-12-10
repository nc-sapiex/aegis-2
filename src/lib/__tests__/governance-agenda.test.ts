import { describe, expect, it } from "vitest";
import {
  ageingBucket,
  ageingProfile,
  assembleAgendaPack,
  humanize,
  notConnectedSection,
  percent,
  ratingDistribution,
  section,
} from "../governance-agenda";

const base = {
  title: "ACB agenda pack",
  committeeName: "Audit Committee of the Board",
  periodLabel: "Q2 FY 2026-27",
  meetingDate: null,
  generatedAt: "2026-12-09T00:00:00.000Z",
  generatedBy: "Head of Internal Audit",
};

describe("assembleAgendaPack", () => {
  it("orders sections canonically, numbers them and lists gaps", () => {
    const pack = assembleAgendaPack({
      ...base,
      sections: [
        section({
          key: "rbia_ratings",
          title: "RBIA ratings",
          source: "Frozen RBIA scores",
          figures: [],
          columns: ["Branch"],
          rows: [["Main"]],
        }),
        notConnectedSection("irac_deviations", "IRAC deviations"),
        section({
          key: "serious_irregularities",
          title: "Serious irregularities",
          source: "Observations",
          figures: [],
          columns: ["Title"],
          rows: [],
        }),
        section({
          key: "rbia_ratings",
          title: "Duplicate",
          source: "x",
          figures: [],
          columns: [],
          rows: [],
        }),
      ],
    });
    expect(pack.sections.map((s) => [s.number, s.key, s.status])).toEqual([
      [1, "serious_irregularities", "empty"],
      [2, "irac_deviations", "not_connected"],
      [3, "rbia_ratings", "ready"],
    ]);
    expect(pack.gaps).toEqual(["Serious irregularities", "IRAC deviations"]);
  });

  it("names the supplying module on a not-connected section", () => {
    const s = notConnectedSection("regulatory_observations", "RBI paras");
    expect(s.source).toBe("Regulatory hub (M19)");
    expect(s.note).toMatch(/Regulatory hub \(M19\)/);
  });

  it("keeps an explicit status over the row-derived one", () => {
    expect(
      section({
        key: "frauds",
        title: "Frauds",
        source: "s",
        figures: [],
        columns: [],
        rows: [],
        status: "ready",
      }).status,
    ).toBe("ready");
  });
});

describe("helpers", () => {
  it("buckets ageing", () => {
    expect([0, 30, 31, 90, 91, 180, 181].map(ageingBucket)).toEqual([
      "0–30",
      "0–30",
      "31–90",
      "31–90",
      "91–180",
      "91–180",
      "Over 180",
    ]);
    expect(ageingProfile([5, 200, 45])).toEqual({
      "0–30": 1,
      "31–90": 1,
      "91–180": 0,
      "Over 180": 1,
    });
  });

  it("counts rating bands in canonical order", () => {
    expect(ratingDistribution(["GOOD", "POOR", "GOOD", "WEIRD"])).toEqual([
      { label: "Very good", value: 0 },
      { label: "Good", value: 2 },
      { label: "Satisfactory", value: 0 },
      { label: "Moderate", value: 0 },
      { label: "Poor", value: 1 },
      { label: "Weird", value: 1 },
    ]);
  });

  it("humanizes codes and computes percentages", () => {
    expect(humanize("BRANCH_RESPONSE_DUE")).toBe("Branch response due");
    expect(percent(1, 3)).toBe(33);
    expect(percent(1, 0)).toBe(0);
  });
});

describe("formatDay", () => {
  it("formats dates as 12 Sep 2026 in India time", async () => {
    const { formatDay } = await import("../governance-agenda");
    expect(formatDay(new Date("2026-09-12T00:00:00.000Z"))).toBe("12 Sep 2026");
    expect(formatDay(new Date("2026-09-11T20:00:00.000Z"))).toBe("12 Sep 2026");
    expect(formatDay(null)).toBe("");
  });
});
