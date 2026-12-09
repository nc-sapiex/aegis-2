import { describe, expect, it } from "vitest";
import {
  HOUSEKEEPING_METRICS,
  defaultThresholds,
  evaluateReading,
  isMonthPeriod,
  monthPeriodLabel,
  parseHousekeepingCsv,
  previousMonthPeriod,
  ragFor,
  resolveThresholds,
  splitCsvLine,
  summariseHousekeeping,
  validateReadingInput,
  validateThreshold,
  worstRag,
  type MetricReading,
} from "../housekeeping-engine";

const reading = (over: Partial<MetricReading> = {}): MetricReading => ({
  branchId: "b1",
  metricType: "INTER_BRANCH",
  period: "2026-11",
  count: null,
  amount: null,
  ageDays: null,
  ...over,
});

describe("catalogue", () => {
  it("covers the SDD p65 metrics plus books, dormant and KYC", () => {
    const types = HOUSEKEEPING_METRICS.map((m) => m.type);
    for (const t of [
      "INTER_BRANCH",
      "INTER_BANK",
      "SUSPENSE",
      "SUNDRY",
      "CLEARING",
      "OFF_BS_REGISTER",
      "BOOKS_BALANCING",
      "DORMANT_ACCOUNTS",
      "KYC_PENDING",
    ]) {
      expect(types).toContain(t);
    }
  });

  it("every default threshold is valid (amber ≤ red)", () => {
    for (const def of HOUSEKEEPING_METRICS) {
      for (const m of def.measures) {
        expect(validateThreshold(m.default.amber, m.default.red)).toBeNull();
      }
    }
  });
});

describe("ragFor", () => {
  const t = { amber: 10, red: 50 };
  it("is GREEN below amber, AMBER from amber, RED from red", () => {
    expect(ragFor(9, t)).toBe("GREEN");
    expect(ragFor(10, t)).toBe("AMBER");
    expect(ragFor(49, t)).toBe("AMBER");
    expect(ragFor(50, t)).toBe("RED");
  });
  it("is null without a value or threshold", () => {
    expect(ragFor(null, t)).toBeNull();
    expect(ragFor(5, undefined)).toBeNull();
    expect(ragFor(Number.NaN, t)).toBeNull();
  });
});

describe("worstRag", () => {
  it("takes the worst, ignoring nulls", () => {
    expect(worstRag(["GREEN", null, "AMBER"])).toBe("AMBER");
    expect(worstRag(["RED", "GREEN"])).toBe("RED");
    expect(worstRag([null, undefined])).toBeNull();
  });
});

describe("thresholds", () => {
  it("overrides replace defaults per metric and measure", () => {
    const table = resolveThresholds([
      { metricType: "SUSPENSE", measure: "AMOUNT", amber: 5, red: 10 },
    ]);
    expect(table.SUSPENSE.AMOUNT).toEqual({ amber: 5, red: 10 });
    expect(table.SUSPENSE.AGE_DAYS).toEqual(
      defaultThresholds().SUSPENSE.AGE_DAYS,
    );
  });

  it("skips unknown, inapplicable and inverted overrides", () => {
    const table = resolveThresholds([
      { metricType: "NOPE", measure: "COUNT", amber: 1, red: 2 },
      { metricType: "OFF_BS_REGISTER", measure: "AMOUNT", amber: 1, red: 2 },
      { metricType: "SUSPENSE", measure: "COUNT", amber: 9, red: 2 },
    ]);
    expect(table).toEqual(defaultThresholds());
  });

  it("validateThreshold rejects negatives and amber above red", () => {
    expect(validateThreshold(-1, 2)).toMatch(/negative/);
    expect(validateThreshold(3, 2)).toMatch(/amber/);
    expect(validateThreshold(2, 2)).toBeNull();
  });
});

describe("evaluateReading", () => {
  const thresholds = defaultThresholds();

  it("is the worst of its measures", () => {
    const r = evaluateReading(
      reading({ count: 2, amount: 150000, ageDays: 10 }),
      thresholds,
    );
    expect(r.measures.map((m) => m.rag)).toEqual(["GREEN", "AMBER", "GREEN"]);
    expect(r.rag).toBe("AMBER");
    expect(r.escalate).toBe(false);
  });

  it("escalates when the oldest entry age is RED", () => {
    const r = evaluateReading(reading({ count: 1, ageDays: 120 }), thresholds);
    expect(r.rag).toBe("RED");
    expect(r.escalate).toBe(true);
  });

  it("ignores measures the metric does not use", () => {
    const r = evaluateReading(
      reading({ metricType: "OFF_BS_REGISTER", count: 0, amount: 1e9 }),
      thresholds,
    );
    expect(r.measures).toHaveLength(1);
    expect(r.rag).toBe("GREEN");
  });

  it("has no RAG when nothing was recorded", () => {
    expect(evaluateReading(reading(), thresholds).rag).toBeNull();
  });
});

describe("summariseHousekeeping", () => {
  const branches = [
    { id: "b1", code: "001", name: "Main" },
    { id: "b2", code: "002", name: "Camp" },
    { id: "b3", code: "003", name: "Fort" },
  ];

  it("orders worst first and counts per metric", () => {
    const s = summariseHousekeeping(
      "2026-11",
      branches,
      [
        reading({ branchId: "b1", count: 1 }),
        reading({ branchId: "b2", count: 60, ageDays: 200 }),
        reading({ branchId: "b2", metricType: "KYC_PENDING", count: 60 }),
        reading({ branchId: "b3", period: "2026-10", count: 999 }),
      ],
      defaultThresholds(),
    );
    expect(s.rows.map((r) => r.branch.id)).toEqual(["b2", "b1", "b3"]);
    expect(s.rows[0].rag).toBe("RED");
    expect(s.rows[0].escalations).toEqual(["INTER_BRANCH"]);
    expect(s.rows[2].rag).toBeNull(); // other period ignored
    const ib = s.totals.find((t) => t.metricType === "INTER_BRANCH")!;
    expect(ib).toMatchObject({ red: 1, amber: 0, green: 1, missing: 1 });
    expect(s.branchesByRag).toEqual({ GREEN: 1, AMBER: 0, RED: 1, NONE: 1 });
    expect(s.healthPercent).toBe(50);
  });

  it("health is null when no branch reported", () => {
    expect(
      summariseHousekeeping("2026-11", branches, [], defaultThresholds())
        .healthPercent,
    ).toBeNull();
  });
});

describe("periods", () => {
  it("validates and labels YYYY-MM", () => {
    expect(isMonthPeriod("2026-11")).toBe(true);
    expect(isMonthPeriod("2026-13")).toBe(false);
    expect(isMonthPeriod("2026-Q3")).toBe(false);
    expect(monthPeriodLabel("2026-11")).toBe("Nov 2026");
  });
  it("steps back across a year", () => {
    expect(previousMonthPeriod("2026-01")).toBe("2025-12");
    expect(previousMonthPeriod("2026-11")).toBe("2026-10");
  });
});

describe("validateReadingInput", () => {
  it("accepts a valid reading", () => {
    expect(
      validateReadingInput({
        metricType: "SUSPENSE",
        period: "2026-11",
        amount: 1234.5,
        ageDays: 40,
      }),
    ).toBeNull();
  });
  it("rejects a measure the metric does not record", () => {
    expect(
      validateReadingInput({
        metricType: "OFF_BS_REGISTER",
        period: "2026-11",
        amount: 10,
      }),
    ).toMatch(/does not record/);
  });
  it("rejects negatives, fractional counts and empty readings", () => {
    const base = { metricType: "INTER_BRANCH", period: "2026-11" };
    expect(validateReadingInput({ ...base, count: -1 })).toMatch(
      /zero or more/,
    );
    expect(validateReadingInput({ ...base, count: 1.5 })).toMatch(/whole/);
    expect(validateReadingInput(base)).toMatch(/at least one/);
    expect(validateReadingInput({ ...base, period: "Nov" })).toMatch(/YYYY-MM/);
  });
});

describe("CSV", () => {
  it("splits quoted fields", () => {
    expect(splitCsvLine('a,"b, c","d ""e"""')).toEqual(["a", "b, c", 'd "e"']);
  });

  it("parses valid rows and reports bad ones by line", () => {
    const csv = [
      "branch_code,period,metric,count,amount,age_days,remarks",
      '001,2026-11,inter_branch,12,"1,50,000",45,"HO entries"',
      "999,2026-11,SUSPENSE,1,,,",
      "001,2026-11,OFF_BS_REGISTER,,500,,",
      "001,2026-11,SUSPENSE,x,,,",
      "",
      "002,2026-11,KYC_PENDING,80,,400,",
    ].join("\n");
    const res = parseHousekeepingCsv(csv, new Set(["001", "002"]));
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({
      line: 2,
      branchCode: "001",
      metricType: "INTER_BRANCH",
      count: 12,
      amount: 150000,
      ageDays: 45,
      remarks: "HO entries",
    });
    expect(res.errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(res.errors[0].message).toMatch(/Unknown branch/);
  });

  it("requires the key columns", () => {
    const res = parseHousekeepingCsv("branch_code,count\n001,1", new Set());
    expect(res.rows).toEqual([]);
    expect(res.errors.map((e) => e.message).join()).toMatch(/period/);
  });

  it("keeps the last duplicate and flags the earlier line", () => {
    const res = parseHousekeepingCsv(
      "branch_code,period,metric,count\n001,2026-11,CLEARING,1\n001,2026-11,CLEARING,4",
      new Set(["001"]),
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].count).toBe(4);
    expect(res.errors[0]).toMatchObject({ line: 2 });
  });

  it("reports an empty file", () => {
    expect(parseHousekeepingCsv("\n\n", new Set()).errors[0].message).toMatch(
      /empty/,
    );
  });
});
