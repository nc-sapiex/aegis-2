import { describe, it, expect } from "vitest";
import { CA_RULE_PACKS, findRulePack } from "@/lib/ca-rule-packs";
import {
  CaRuleDefinitionSchema,
  checkRuleAgainstSchema,
  evaluateRule,
  buildLookup,
  type EngineRow,
} from "@/lib/ca-rule-engine";
import type { CaRow } from "@/lib/ca-data-schemas";

const allRules = CA_RULE_PACKS.flatMap((p) =>
  p.rules.map((r) => ({ pack: p, rule: r })),
);

function rule(code: string) {
  const hit = allRules.find((r) => r.rule.code === code);
  if (!hit) throw new Error(code);
  return hit.rule;
}

function rows(...data: CaRow[]): EngineRow[] {
  return data.map((d, i) => ({
    rowKey: `R${i + 1}`,
    branchCode: "B01",
    data: d,
  }));
}

const ctx = { asOf: "2026-12-01", lookups: {} };

describe("seeded rule packs", () => {
  it("cover the six SDD rule categories", () => {
    expect(CA_RULE_PACKS.map((p) => p.category).sort()).toEqual([
      "CASH",
      "CREDIT",
      "KYC_AML",
      "NPA",
      "OPERATIONAL",
      "STAFF",
    ]);
  });

  it("have unique rule codes across packs", () => {
    const codes = allRules.map((r) => r.rule.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it.each(allRules.map((r) => [r.rule.code, r.rule] as const))(
    "%s parses and names only declared fields",
    (_code, r) => {
      expect(CaRuleDefinitionSchema.safeParse(r.definition).success).toBe(true);
      expect(checkRuleAgainstSchema(r.definition, r.domain)).toEqual([]);
    },
  );

  it("finds a pack by code", () => {
    expect(findRulePack("npa")?.rules.length).toBeGreaterThan(0);
    expect(findRulePack("nope")).toBeUndefined();
  });
});

describe("seeded rules behave as described", () => {
  it("CR-04 flags an EMI with no loan in the master, only when a loan upload exists", () => {
    const txns = rows(
      { txnType: "EMI", accountNo: "L1" },
      { txnType: "EMI", accountNo: "L9" },
      { txnType: "CREDIT", accountNo: "L9" },
    );
    const def = rule("CR-04").definition;
    expect(evaluateRule(def, txns, ctx)).toEqual([]);
    const lookups = {
      "LOANS.accountNo": buildLookup(
        [{ data: { accountNo: "L1" } }],
        "accountNo",
      ),
    };
    expect(
      evaluateRule(def, txns, { ...ctx, lookups }).map((m) => m.rowRef),
    ).toEqual(["R2"]);
  });

  it("CA-01 catches structuring around ₹50,000", () => {
    const txns = rows(
      {
        channel: "CASH",
        txnType: "CREDIT",
        accountNo: "A1",
        txnDate: "2026-11-30",
        amount: 49000,
      },
      {
        channel: "CASH",
        txnType: "CREDIT",
        accountNo: "A1",
        txnDate: "2026-11-30",
        amount: 48000,
      },
    );
    expect(evaluateRule(rule("CA-01").definition, txns, ctx)).toHaveLength(1);
  });

  it("CA-03 needs three over-limit days at one branch", () => {
    const day = (amount: number) => ({
      entryType: "CASH_BALANCE",
      branchCode: "B01",
      amount,
      retentionLimit: 1000,
    });
    expect(
      evaluateRule(
        rule("CA-03").definition,
        rows(day(2000), day(2000), day(500)),
        ctx,
      ),
    ).toEqual([]);
    expect(
      evaluateRule(
        rule("CA-03").definition,
        rows(day(2000), day(2000), day(1500)),
        ctx,
      ),
    ).toHaveLength(1);
  });

  it("KY-02 flags a PEP whose enhanced DD is blank or No", () => {
    const def = rule("KY-02").definition;
    const out = evaluateRule(
      def,
      rows(
        { isPep: true, eddCompleted: null },
        { isPep: true, eddCompleted: false },
        { isPep: true, eddCompleted: true },
        { isPep: false },
      ),
      ctx,
    );
    expect(out.map((m) => m.rowRef)).toEqual(["R1", "R2"]);
  });

  it("KY-03 treats a missing KYC date on a high-risk customer as overdue", () => {
    const out = evaluateRule(
      rule("KY-03").definition,
      rows(
        { riskCategory: "HIGH", kycUpdatedDate: null },
        { riskCategory: "HIGH", kycUpdatedDate: "2024-11-01" },
        { riskCategory: "HIGH", kycUpdatedDate: "2025-11-01" },
        { riskCategory: "LOW", kycUpdatedDate: null },
      ),
      ctx,
    );
    expect(out.map((m) => m.rowRef)).toEqual(["R1", "R2"]);
  });

  it("NP-02 flags DPD over 90 that is still standard or SMA", () => {
    const out = evaluateRule(
      rule("NP-02").definition,
      rows(
        { assetClass: "SMA2", dpd: 95 },
        { assetClass: "SUBSTANDARD", dpd: 120 },
        { assetClass: "STANDARD", dpd: 90 },
      ),
      ctx,
    );
    expect(out.map((m) => m.rowRef)).toEqual(["R1"]);
  });

  it("OP-01 flags suspense older than 30 days with a balance", () => {
    const out = evaluateRule(
      rule("OP-01").definition,
      rows(
        { entryType: "SUSPENSE", amount: 100, entryDate: "2026-10-01" },
        { entryType: "SUSPENSE", amount: 0, entryDate: "2026-10-01" },
        { entryType: "SUSPENSE", amount: 100, entryDate: "2026-11-15" },
        { entryType: "PNL", amount: 100, entryDate: "2026-10-01" },
      ),
      ctx,
    );
    expect(out.map((m) => m.rowRef)).toEqual(["R1"]);
  });

  it("ST-01 flags the same maker and checker; ST-03 flags after-hours high value", () => {
    expect(
      evaluateRule(
        rule("ST-01").definition,
        rows(
          { makerId: "U1", checkerId: "U1" },
          { makerId: "U1", checkerId: "U2" },
        ),
        ctx,
      ),
    ).toHaveLength(1);
    expect(
      evaluateRule(
        rule("ST-03").definition,
        rows(
          { txnTime: "19:30", amount: 150000 },
          { txnTime: "11:00", amount: 150000 },
          { txnTime: "19:30", amount: 5000 },
        ),
        ctx,
      ).map((m) => m.rowRef),
    ).toEqual(["R1"]);
  });
});
