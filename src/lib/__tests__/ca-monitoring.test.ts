import { describe, it, expect } from "vitest";
import {
  branchesBreaching,
  computeCoverage,
  coveragePct,
  weekStartOf,
  weeklyTrend,
} from "@/lib/ca-monitoring";

describe("coveragePct", () => {
  it("rounds to one decimal and caps at 100", () => {
    expect(coveragePct(1, 3)).toBe(33.3);
    expect(coveragePct(5, 4)).toBe(100);
    expect(coveragePct(0, 0)).toBeNull();
  });
});

describe("computeCoverage", () => {
  it("counts a domain's rows as tested only with an upload and an active rule", () => {
    const c = computeCoverage([
      { domain: "LOANS", rows: 800, hasUpload: true, activeRules: 4 },
      { domain: "KYC", rows: 200, hasUpload: true, activeRules: 0 },
      { domain: "GL", rows: 0, hasUpload: false, activeRules: 3 },
    ]);
    expect(c.rowsIngested).toBe(1000);
    expect(c.rowsTested).toBe(800);
    expect(c.populationPct).toBe(80);
    expect(c.domainsCovered).toBe(1);
    expect(c.domainPct).toBe(16.7);
    expect(c.perDomain).toHaveLength(6);
    expect(c.perDomain.find((d) => d.domain === "STAFF")).toMatchObject({
      tested: false,
      rows: 0,
    });
  });

  it("reports no population coverage before any data arrives", () => {
    expect(computeCoverage([]).populationPct).toBeNull();
    expect(computeCoverage([]).domainPct).toBe(0);
  });
});

describe("weeklyTrend", () => {
  it("finds the Monday of a week", () => {
    expect(weekStartOf("2026-12-09")).toBe("2026-12-07"); // Wednesday
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday
  });

  it("buckets exceptions into the last N weeks by severity, oldest first", () => {
    const trend = weeklyTrend(
      [
        { detectedOn: "2026-12-08T10:00:00.000Z", severity: "HIGH" },
        { detectedOn: "2026-12-09", severity: "CRITICAL" },
        { detectedOn: "2026-12-01", severity: "MEDIUM" },
        { detectedOn: "2026-10-01", severity: "LOW" }, // outside the window
      ],
      "2026-12-09",
      3,
    );
    expect(trend.map((b) => b.weekStart)).toEqual([
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
    ]);
    expect(trend[2]).toMatchObject({ HIGH: 1, CRITICAL: 1, total: 2 });
    expect(trend[1]).toMatchObject({ MEDIUM: 1, total: 1 });
    expect(trend[0].total).toBe(0);
  });
});

describe("branchesBreaching", () => {
  it("lists branches at or over the threshold, worst first", () => {
    const out = branchesBreaching(
      [
        { branchCode: "B03", open: 9, openHighOrCritical: 2 },
        { branchCode: "B01", open: 5, openHighOrCritical: 4 },
        { branchCode: "B02", open: 7, openHighOrCritical: 4 },
        { branchCode: "B04", open: 1, openHighOrCritical: 1 },
      ],
      2,
    );
    expect(out.map((b) => b.branchCode)).toEqual(["B02", "B01", "B03"]);
  });
});
