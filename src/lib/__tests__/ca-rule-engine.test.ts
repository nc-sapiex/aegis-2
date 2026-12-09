import { describe, it, expect } from "vitest";
import {
  evaluateRule,
  evaluateCondition,
  mergeCurrentRows,
  buildLookup,
  daysBetween,
  referencedFields,
  referencedLookups,
  checkRuleAgainstSchema,
  CaRuleDefinitionSchema,
  type EngineRow,
  type EngineContext,
  type CaRuleDefinition,
} from "@/lib/ca-rule-engine";
import type { CaRow } from "@/lib/ca-data-schemas";

const ctx: EngineContext = { asOf: "2026-12-01", lookups: {} };

function row(key: string, data: CaRow, branchCode = "B01"): EngineRow {
  return { rowKey: key, branchCode, data };
}

describe("daysBetween", () => {
  it("counts whole days across month and leap boundaries", () => {
    expect(daysBetween("2026-11-01", "2026-12-01")).toBe(30);
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2026-12-01", "2026-11-30")).toBe(-1);
  });
  it("returns null for a non-date", () => {
    expect(daysBetween("01/12/2026", "2026-12-01")).toBeNull();
  });
});

describe("evaluateCondition — comparisons", () => {
  const r: CaRow = {
    amount: 150000,
    limit: 100000,
    status: "DORMANT",
    flag: false,
    maker: "U1",
    checker: "u1",
    blank: null,
  };

  it("compares a field with a constant", () => {
    expect(
      evaluateCondition({ op: "gt", field: "amount", value: 100000 }, r, ctx),
    ).toBe(true);
    expect(
      evaluateCondition({ op: "lte", field: "amount", value: 100000 }, r, ctx),
    ).toBe(false);
  });

  it("compares a field with another field", () => {
    expect(
      evaluateCondition(
        { op: "gt", field: "amount", valueField: "limit" },
        r,
        ctx,
      ),
    ).toBe(true);
  });

  it("compares strings case-insensitively", () => {
    expect(
      evaluateCondition(
        { op: "eq", field: "maker", valueField: "checker" },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { op: "eq", field: "status", value: "dormant" },
        r,
        ctx,
      ),
    ).toBe(true);
  });

  it("compares booleans for equality only", () => {
    expect(
      evaluateCondition({ op: "eq", field: "flag", value: false }, r, ctx),
    ).toBe(true);
    expect(
      evaluateCondition({ op: "gt", field: "flag", value: false }, r, ctx),
    ).toBe(false);
  });

  it("never matches a comparison with a blank side", () => {
    expect(
      evaluateCondition({ op: "neq", field: "blank", value: 1 }, r, ctx),
    ).toBe(false);
    expect(
      evaluateCondition(
        { op: "gt", field: "amount", valueField: "blank" },
        r,
        ctx,
      ),
    ).toBe(false);
    expect(
      evaluateCondition({ op: "eq", field: "missing", value: 1 }, r, ctx),
    ).toBe(false);
  });

  it("handles in / notIn / between / blank", () => {
    expect(
      evaluateCondition(
        { op: "in", field: "status", values: ["DORMANT", "INOPERATIVE"] },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { op: "notIn", field: "status", values: ["ACTIVE"] },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { op: "notIn", field: "blank", values: ["ACTIVE"] },
        r,
        ctx,
      ),
    ).toBe(false);
    expect(
      evaluateCondition(
        { op: "between", field: "amount", min: 150000, max: 150000 },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(evaluateCondition({ op: "blank", field: "blank" }, r, ctx)).toBe(
      true,
    );
    expect(evaluateCondition({ op: "notBlank", field: "maker" }, r, ctx)).toBe(
      true,
    );
  });

  it("composes with all / any / not", () => {
    expect(
      evaluateCondition(
        {
          op: "all",
          conditions: [
            { op: "gt", field: "amount", value: 1 },
            { op: "not", condition: { op: "eq", field: "flag", value: true } },
          ],
        },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        {
          op: "any",
          conditions: [
            { op: "lt", field: "amount", value: 1 },
            { op: "blank", field: "maker" },
          ],
        },
        r,
        ctx,
      ),
    ).toBe(false);
  });
});

describe("evaluateCondition — date gaps, round amounts, after hours, lookups", () => {
  it("measures a date gap to the as-of date or to another field", () => {
    const r: CaRow = { booked: "2026-10-01", settled: "2026-10-20" };
    expect(
      evaluateCondition(
        { op: "dateGap", from: "booked", cmp: "gt", days: 60 },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { op: "dateGap", from: "booked", cmp: "gt", days: 61 },
        r,
        ctx,
      ),
    ).toBe(false);
    expect(
      evaluateCondition(
        { op: "dateGap", from: "booked", to: "settled", cmp: "lte", days: 19 },
        r,
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { op: "dateGap", from: "missing", cmp: "gt", days: 0 },
        r,
        ctx,
      ),
    ).toBe(false);
  });

  it("detects round amounts above a floor", () => {
    const at = (amount: number) => ({ amount }) as CaRow;
    const c = {
      op: "roundAmount" as const,
      field: "amount",
      multiple: 50000,
      min: 200000,
    };
    expect(evaluateCondition(c, at(250000), ctx)).toBe(true);
    expect(evaluateCondition(c, at(-300000), ctx)).toBe(true);
    expect(evaluateCondition(c, at(150000), ctx)).toBe(false);
    expect(evaluateCondition(c, at(250001), ctx)).toBe(false);
    expect(
      evaluateCondition(
        { op: "roundAmount", field: "amount", multiple: 1000 },
        at(0),
        ctx,
      ),
    ).toBe(false);
  });

  it("flags times outside the window from the string, independent of timezone", () => {
    const c = {
      op: "afterHours" as const,
      field: "t",
      start: "09:00",
      end: "18:00",
    };
    expect(evaluateCondition(c, { t: "08:59" }, ctx)).toBe(true);
    expect(evaluateCondition(c, { t: "09:00" }, ctx)).toBe(false);
    expect(evaluateCondition(c, { t: "17:59" }, ctx)).toBe(false);
    expect(evaluateCondition(c, { t: "18:00" }, ctx)).toBe(true);
    expect(evaluateCondition(c, { t: null }, ctx)).toBe(false);
  });

  it("checks membership in a cross-dataset lookup", () => {
    const withStaff: EngineContext = {
      ...ctx,
      lookups: {
        "STAFF.accountNo": buildLookup(
          [{ data: { accountNo: "sb-001" } }, { data: { accountNo: null } }],
          "accountNo",
        ),
      },
    };
    const c = {
      op: "inLookup" as const,
      field: "acct",
      lookup: "STAFF.accountNo",
    };
    expect(evaluateCondition(c, { acct: "SB-001" }, withStaff)).toBe(true);
    expect(evaluateCondition(c, { acct: "SB-002" }, withStaff)).toBe(false);
    expect(
      evaluateCondition(
        { ...c, op: "notInLookup" },
        { acct: "SB-002" },
        withStaff,
      ),
    ).toBe(true);
  });

  it("matches nothing when the lookup dataset was never uploaded", () => {
    const c = {
      op: "notInLookup" as const,
      field: "acct",
      lookup: "LOANS.accountNo",
    };
    expect(evaluateCondition(c, { acct: "L1" }, ctx)).toBe(false);
  });
});

describe("evaluateRule — row rules", () => {
  it("returns one match per hit row with fingerprint, branch and referenced fields", () => {
    const def: CaRuleDefinition = {
      kind: "row",
      when: {
        op: "gt",
        field: "sanctionAmount",
        valueField: "sanctionAuthorityLimit",
      },
    };
    const rows = [
      row("L1", {
        sanctionAmount: 600000,
        sanctionAuthorityLimit: 500000,
        borrowerName: "A",
      }),
      row("L2", {
        sanctionAmount: 400000,
        sanctionAuthorityLimit: 500000,
        borrowerName: "B",
      }),
      row(
        "L3",
        {
          sanctionAmount: 900000,
          sanctionAuthorityLimit: 500000,
          borrowerName: "C",
        },
        "B02",
      ),
    ];
    const matches = evaluateRule(def, rows, ctx);
    expect(matches.map((m) => m.rowRef)).toEqual(["L1", "L3"]);
    expect(matches[1]).toEqual({
      fingerprint: "row:L3",
      rowRef: "L3",
      branchCode: "B02",
      rowKeys: ["L3"],
      detail: { sanctionAmount: 900000, sanctionAuthorityLimit: 500000 },
    });
  });

  it("is deterministic: the same rows give the same fingerprints", () => {
    const def: CaRuleDefinition = {
      kind: "row",
      when: { op: "eq", field: "x", value: 1 },
    };
    const rows = [row("A", { x: 1 }), row("B", { x: 1 })];
    expect(evaluateRule(def, rows, ctx).map((m) => m.fingerprint)).toEqual(
      evaluateRule(def, rows, ctx).map((m) => m.fingerprint),
    );
  });
});

describe("evaluateRule — duplicates", () => {
  it("groups rows sharing keys, ignoring blank keys and case", () => {
    const def: CaRuleDefinition = {
      kind: "duplicate",
      keys: ["pan"],
      minCount: 2,
    };
    const rows = [
      row("C1", { pan: "ABCDE1234F" }),
      row("C2", { pan: "abcde1234f" }, "B02"),
      row("C3", { pan: "ZZZZZ9999Z" }),
      row("C4", { pan: null }),
      row("C5", { pan: null }),
    ];
    const [m, ...rest] = evaluateRule(def, rows, ctx);
    expect(rest).toEqual([]);
    expect(m.fingerprint).toBe("dup:ABCDE1234F");
    expect(m.rowKeys).toEqual(["C1", "C2"]);
    expect(m.branchCode).toBeNull(); // spans two branches
    expect(m.detail).toEqual({ pan: "ABCDE1234F", count: 2 });
  });

  it("applies a where filter, minCount and a minimum sum", () => {
    const def: CaRuleDefinition = {
      kind: "duplicate",
      where: { op: "eq", field: "entryType", value: "CASH_BALANCE" },
      keys: ["branchCode"],
      minCount: 3,
      sumField: "amount",
      minSum: 100,
    };
    const day = (k: string, amount: number, entryType = "CASH_BALANCE") =>
      row(k, { branchCode: "B01", amount, entryType });
    expect(
      evaluateRule(
        def,
        [day("1", 50), day("2", 50), day("3", 50, "OTHER")],
        ctx,
      ),
    ).toEqual([]);
    expect(
      evaluateRule(def, [day("1", 10), day("2", 10), day("3", 10)], ctx),
    ).toEqual([]);
    const [m] = evaluateRule(
      def,
      [day("1", 50), day("2", 50), day("3", 50)],
      ctx,
    );
    expect(m.detail).toEqual({ branchCode: "B01", count: 3, sum: 150 });
    expect(m.branchCode).toBe("B01");
  });

  it("abbreviates the row reference of a large group", () => {
    const def: CaRuleDefinition = {
      kind: "duplicate",
      keys: ["m"],
      minCount: 2,
    };
    const rows = Array.from({ length: 7 }, (_, i) => row(`T${i}`, { m: "U9" }));
    expect(evaluateRule(def, rows, ctx)[0].rowRef).toBe(
      "T0, T1, T2, T3, T4 +2 more",
    );
  });
});

describe("evaluateRule — same-day split detection", () => {
  const def: CaRuleDefinition = {
    kind: "split",
    where: { op: "eq", field: "channel", value: "CASH" },
    groupBy: ["accountNo"],
    dateField: "txnDate",
    amountField: "amount",
    threshold: 50000,
    minCount: 2,
  };
  const txn = (
    k: string,
    accountNo: string,
    txnDate: string,
    amount: number,
    channel = "CASH",
  ) => row(k, { accountNo, txnDate, amount, channel });

  it("flags several sub-threshold credits on one day that together reach it", () => {
    const rows = [
      txn("T1", "A1", "2026-11-30", 30000),
      txn("T2", "A1", "2026-11-30", 25000),
      txn("T3", "A1", "2026-11-29", 49000), // other day
      txn("T4", "A2", "2026-11-30", 20000),
      txn("T5", "A2", "2026-11-30", 20000), // sum 40,000 < threshold
    ];
    const matches = evaluateRule(def, rows, ctx);
    expect(matches).toHaveLength(1);
    expect(matches[0].fingerprint).toBe("split:A1|2026-11-30");
    expect(matches[0].detail).toMatchObject({
      count: 2,
      sum: 55000,
      threshold: 50000,
    });
  });

  it("ignores rows at or above the threshold and rows outside the where filter", () => {
    const rows = [
      txn("T1", "A1", "2026-11-30", 50000),
      txn("T2", "A1", "2026-11-30", 30000),
      txn("T3", "A1", "2026-11-30", 30000, "TRANSFER"),
    ];
    expect(evaluateRule(def, rows, ctx)).toEqual([]);
  });
});

describe("static analysis", () => {
  const def: CaRuleDefinition = {
    kind: "row",
    when: {
      op: "all",
      conditions: [
        { op: "eq", field: "txnType", value: "EMI" },
        { op: "notInLookup", field: "accountNo", lookup: "LOANS.accountNo" },
        { op: "dateGap", from: "txnDate", cmp: "gt", days: 1 },
      ],
    },
  };

  it("lists referenced fields and lookups", () => {
    expect(referencedFields(def)).toEqual(["txnType", "accountNo", "txnDate"]);
    expect(referencedLookups(def)).toEqual(["LOANS.accountNo"]);
  });

  it("accepts a definition whose fields the domain declares", () => {
    expect(checkRuleAgainstSchema(def, "TRANSACTIONS")).toEqual([]);
  });

  it("reports unknown fields and lookups", () => {
    expect(checkRuleAgainstSchema(def, "KYC")).toContain(
      'Unknown KYC field "txnType"',
    );
    const bad: CaRuleDefinition = {
      kind: "row",
      when: { op: "inLookup", field: "accountNo", lookup: "NOPE.accountNo" },
    };
    expect(checkRuleAgainstSchema(bad, "TRANSACTIONS")).toEqual([
      'Unknown lookup domain "NOPE"',
    ]);
  });
});

describe("CaRuleDefinitionSchema", () => {
  it("parses a nested definition", () => {
    expect(CaRuleDefinitionSchema.safeParse(def()).success).toBe(true);
    function def() {
      return {
        kind: "row",
        when: {
          op: "any",
          conditions: [
            { op: "blank", field: "a" },
            { op: "not", condition: { op: "eq", field: "b", value: 1 } },
          ],
        },
      };
    }
  });

  it("rejects a comparison with both or neither of value and valueField", () => {
    expect(
      CaRuleDefinitionSchema.safeParse({
        kind: "row",
        when: { op: "eq", field: "a" },
      }).success,
    ).toBe(false);
    expect(
      CaRuleDefinitionSchema.safeParse({
        kind: "row",
        when: { op: "eq", field: "a", value: 1, valueField: "b" },
      }).success,
    ).toBe(false);
  });

  it("rejects malformed times, inverted ranges and a duplicate minCount below 2", () => {
    expect(
      CaRuleDefinitionSchema.safeParse({
        kind: "row",
        when: { op: "afterHours", field: "t", start: "9am", end: "18:00" },
      }).success,
    ).toBe(false);
    expect(
      CaRuleDefinitionSchema.safeParse({
        kind: "row",
        when: { op: "between", field: "a", min: 5, max: 1 },
      }).success,
    ).toBe(false);
    expect(
      CaRuleDefinitionSchema.safeParse({
        kind: "duplicate",
        keys: ["a"],
        minCount: 1,
      }).success,
    ).toBe(false);
  });
});

describe("mergeCurrentRows", () => {
  it("combines same-date uploads, newest first winning a repeated row key", () => {
    const merged = mergeCurrentRows([
      { uploadId: "new", rows: [row("A", { v: 2 }), row("C", { v: 3 })] },
      { uploadId: "old", rows: [row("A", { v: 1 }), row("B", { v: 1 })] },
    ]);
    expect(merged.rows.map((r) => [r.rowKey, r.data.v])).toEqual([
      ["A", 2],
      ["C", 3],
      ["B", 1],
    ]);
    expect(merged.uploadOf.get("A")).toBe("new");
    expect(merged.uploadOf.get("B")).toBe("old");
  });
});
