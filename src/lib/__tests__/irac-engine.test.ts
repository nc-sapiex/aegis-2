import { describe, it, expect } from "vitest";
import {
  DEFAULT_IRAC_PARAMETERS as P,
  addDays,
  addMonths,
  daysBetween,
  effectiveDpd,
  classifyLoan,
  requiredProvision,
  evaluateLoan,
  runIrac,
  canonicalEngineInput,
  canonicalEngineOutput,
  formatIsoDate,
  isIsoDate,
  type IracLoanInput,
  type IracParameters,
} from "../irac-engine";

const AS_ON = "2026-03-31";

function loan(over: Partial<IracLoanInput> = {}): IracLoanInput {
  return {
    recordId: "r1",
    branchId: "b1",
    accountNo: "A001",
    facilityType: "TERM_LOAN",
    sector: "OTHER",
    outstanding: 100000,
    overdueSince: null,
    dpd: 0,
    securityValue: 0,
    bankClassification: "STANDARD",
    bankProvision: 400,
    ...over,
  };
}

/** Loan whose NPA date is exactly `npaDate` (overdue since npaDate − 91 days). */
function loanWithNpaDate(npaDate: string, over: Partial<IracLoanInput> = {}) {
  return loan({ overdueSince: addDays(npaDate, -91), ...over });
}

describe("calendar arithmetic", () => {
  it("counts whole days across a leap February", () => {
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2025-02-28", "2025-03-01")).toBe(1);
    expect(daysBetween("2026-03-31", "2026-03-01")).toBe(-30);
  });

  it("adds months clamping the day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2025-11-15", 3)).toBe("2026-02-15");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
  });

  it("rejects malformed and impossible dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("31/03/2026")).toBe(false);
    expect(isIsoDate("2026-03-31")).toBe(true);
    expect(() => daysBetween("2026-13-01", AS_ON)).toThrow();
  });

  it("formats dates as DESIGN.md asks", () => {
    expect(formatIsoDate("2026-09-12")).toBe("12 Sep 2026");
  });
});

describe("effectiveDpd", () => {
  it("prefers overdueSince over the reported DPD", () => {
    expect(effectiveDpd({ overdueSince: "2026-01-01", dpd: 5 }, AS_ON)).toBe(
      89,
    );
  });
  it("uses reported DPD when overdueSince is absent, never negative", () => {
    expect(effectiveDpd({ overdueSince: null, dpd: 120 }, AS_ON)).toBe(120);
    expect(effectiveDpd({ overdueSince: null, dpd: -3 }, AS_ON)).toBe(0);
    expect(effectiveDpd({ overdueSince: "2026-04-10", dpd: 0 }, AS_ON)).toBe(0);
  });
});

describe("classifyLoan — 90-day NPA boundary", () => {
  it("DPD 90 is Standard", () => {
    const c = classifyLoan(loan({ dpd: 90 }), P, AS_ON);
    expect(c).toEqual({ dpd: 90, npaDate: null, classification: "STANDARD" });
  });

  it("DPD 91 is Sub-standard, NPA from the as-on date", () => {
    const c = classifyLoan(loan({ dpd: 91 }), P, AS_ON);
    expect(c.classification).toBe("SUB_STANDARD");
    expect(c.npaDate).toBe(AS_ON);
  });

  it("the NPA date is overdue-since + 91 days", () => {
    const c = classifyLoan(loan({ overdueSince: "2025-12-01" }), P, AS_ON);
    expect(c.dpd).toBe(120);
    expect(c.npaDate).toBe(addDays("2025-12-01", 91));
  });

  it("CC/OD and bills use the same 90-day out-of-order rule by default", () => {
    for (const facilityType of ["CC_OD", "BILLS"] as const) {
      expect(
        classifyLoan(loan({ facilityType, dpd: 90 }), P, AS_ON).classification,
      ).toBe("STANDARD");
      expect(
        classifyLoan(loan({ facilityType, dpd: 91 }), P, AS_ON).classification,
      ).toBe("SUB_STANDARD");
    }
  });

  it("agricultural facilities follow their own configurable threshold", () => {
    const params: IracParameters = {
      ...P,
      npaOverdueDays: { ...P.npaOverdueDays, AGRI_SHORT: 365 },
    };
    expect(
      classifyLoan(
        loan({ facilityType: "AGRI_SHORT", dpd: 365 }),
        params,
        AS_ON,
      ).classification,
    ).toBe("STANDARD");
    expect(
      classifyLoan(
        loan({ facilityType: "AGRI_SHORT", dpd: 366 }),
        params,
        AS_ON,
      ).classification,
    ).toBe("SUB_STANDARD");
  });

  it("honours a changed NPA threshold", () => {
    const params: IracParameters = {
      ...P,
      npaOverdueDays: { ...P.npaOverdueDays, TERM_LOAN: 60 },
    };
    expect(classifyLoan(loan({ dpd: 61 }), params, AS_ON).classification).toBe(
      "SUB_STANDARD",
    );
  });
});

describe("classifyLoan — age buckets", () => {
  it("exactly 12 months in NPA is still Sub-standard; the next day is D1", () => {
    const npa = "2025-03-31";
    expect(classifyLoan(loanWithNpaDate(npa), P, AS_ON).classification).toBe(
      "SUB_STANDARD",
    );
    const dayLater = loanWithNpaDate(addDays(npa, -1));
    expect(classifyLoan(dayLater, P, AS_ON).classification).toBe("DOUBTFUL_1");
  });

  it("exactly 24 months in NPA is D1; the next day is D2", () => {
    const npa = "2024-03-31";
    expect(classifyLoan(loanWithNpaDate(npa), P, AS_ON).classification).toBe(
      "DOUBTFUL_1",
    );
    expect(
      classifyLoan(loanWithNpaDate(addDays(npa, -1)), P, AS_ON).classification,
    ).toBe("DOUBTFUL_2");
  });

  it("exactly 48 months in NPA is D2; the next day is D3", () => {
    const npa = "2022-03-31";
    expect(classifyLoan(loanWithNpaDate(npa), P, AS_ON).classification).toBe(
      "DOUBTFUL_2",
    );
    expect(
      classifyLoan(loanWithNpaDate(addDays(npa, -1)), P, AS_ON).classification,
    ).toBe("DOUBTFUL_3");
  });

  it("month-end NPA dates clamp (NPA 29 Feb 2024 → sub-standard through 28 Feb 2025)", () => {
    const l = loanWithNpaDate("2024-02-29");
    expect(classifyLoan(l, P, "2025-02-28").classification).toBe(
      "SUB_STANDARD",
    );
    expect(classifyLoan(l, P, "2025-03-01").classification).toBe("DOUBTFUL_1");
  });

  it("works from reported DPD alone", () => {
    // 91 + 366 days overdue on 31 Mar 2026 → NPA date 31 Mar 2025 − 1 day
    expect(classifyLoan(loan({ dpd: 91 + 366 }), P, AS_ON).classification).toBe(
      "DOUBTFUL_1",
    );
    expect(classifyLoan(loan({ dpd: 91 + 365 }), P, AS_ON).classification).toBe(
      "SUB_STANDARD",
    );
  });
});

describe("classifyLoan — Loss by erosion of security", () => {
  it("NPA with security under 10% of outstanding is Loss", () => {
    const c = classifyLoan(
      loan({ dpd: 100, outstanding: 100000, securityValue: 9999.99 }),
      P,
      AS_ON,
    );
    expect(c.classification).toBe("LOSS");
  });

  it("security of exactly 10% is not Loss", () => {
    const c = classifyLoan(
      loan({ dpd: 100, outstanding: 100000, securityValue: 10000 }),
      P,
      AS_ON,
    );
    expect(c.classification).toBe("SUB_STANDARD");
  });

  it("zero security is unsecured, aged rather than Loss", () => {
    const c = classifyLoan(loan({ dpd: 100, securityValue: 0 }), P, AS_ON);
    expect(c.classification).toBe("SUB_STANDARD");
  });

  it("a Standard account is never Loss, whatever its security", () => {
    const c = classifyLoan(loan({ dpd: 10, securityValue: 1 }), P, AS_ON);
    expect(c.classification).toBe("STANDARD");
  });

  it("erosion rule can be switched off", () => {
    const c = classifyLoan(
      loan({ dpd: 100, securityValue: 1 }),
      { ...P, lossSecurityErosionPct: 0 },
      AS_ON,
    );
    expect(c.classification).toBe("SUB_STANDARD");
  });
});

describe("requiredProvision", () => {
  it("standard assets by sector", () => {
    const os = { outstanding: 1000000, securityValue: 0 };
    expect(
      requiredProvision("STANDARD", { ...os, sector: "AGRICULTURE" }, P)
        .required,
    ).toBe(2500);
    expect(
      requiredProvision("STANDARD", { ...os, sector: "SME" }, P).required,
    ).toBe(2500);
    expect(
      requiredProvision("STANDARD", { ...os, sector: "CRE" }, P).required,
    ).toBe(10000);
    expect(
      requiredProvision("STANDARD", { ...os, sector: "CRE_RH" }, P).required,
    ).toBe(7500);
    expect(
      requiredProvision("STANDARD", { ...os, sector: "HOUSING" }, P).required,
    ).toBe(4000);
    expect(
      requiredProvision("STANDARD", { ...os, sector: "OTHER" }, P).required,
    ).toBe(4000);
  });

  it("sub-standard is 10% of total outstanding by default", () => {
    const r = requiredProvision(
      "SUB_STANDARD",
      { outstanding: 100000, securityValue: 60000, sector: "OTHER" },
      P,
    );
    expect(r).toEqual({
      securedPortion: 60000,
      unsecuredPortion: 40000,
      required: 10000,
    });
  });

  it("doubtful splits secured and unsecured portions", () => {
    const l = {
      outstanding: 100000,
      securityValue: 60000,
      sector: "OTHER" as const,
    };
    // 60,000 × rate + 40,000 × 100%
    expect(requiredProvision("DOUBTFUL_1", l, P).required).toBe(12000 + 40000);
    expect(requiredProvision("DOUBTFUL_2", l, P).required).toBe(18000 + 40000);
    expect(requiredProvision("DOUBTFUL_3", l, P).required).toBe(60000 + 40000);
  });

  it("security above outstanding caps the secured portion", () => {
    const r = requiredProvision(
      "DOUBTFUL_1",
      { outstanding: 50000, securityValue: 80000, sector: "OTHER" },
      P,
    );
    expect(r.securedPortion).toBe(50000);
    expect(r.unsecuredPortion).toBe(0);
    expect(r.required).toBe(10000);
  });

  it("loss is 100% of outstanding", () => {
    expect(
      requiredProvision(
        "LOSS",
        { outstanding: 12345.67, securityValue: 500, sector: "OTHER" },
        P,
      ).required,
    ).toBe(12345.67);
  });

  it("rounds to whole paise", () => {
    // 0.40% of 1,234.57 = 4.93828 → 4.94
    expect(
      requiredProvision(
        "STANDARD",
        { outstanding: 1234.57, securityValue: 0, sector: "OTHER" },
        P,
      ).required,
    ).toBe(4.94);
  });
});

describe("evaluateLoan — deviations", () => {
  it("no deviation when the bank matches the norms", () => {
    const r = evaluateLoan(loan({ bankProvision: 400 }), P, AS_ON);
    expect(r.deviations).toEqual([]);
    expect(r.exceptions).toEqual([]);
    expect(r.provisionShortfall).toBe(0);
  });

  it("bank Standard, norms NPA → delayed NPA recognition + provision shortfall", () => {
    const r = evaluateLoan(
      loan({ dpd: 120, bankClassification: "STANDARD", bankProvision: 400 }),
      P,
      AS_ON,
    );
    expect(r.computedClassification).toBe("SUB_STANDARD");
    expect(r.deviations).toEqual([
      "DELAYED_NPA_RECOGNITION",
      "PROVISION_SHORTFALL",
    ]);
    expect(r.exceptions.map((e) => [e.type, e.severity, e.amount])).toEqual([
      ["DELAYED_NPA_RECOGNITION", "HIGH", 0],
      ["PROVISION_SHORTFALL", "MEDIUM", 9600],
    ]);
    expect(r.exceptions[0].detail).toContain("Bank classifies Standard");
    expect(r.exceptions[0].detail).toContain("DPD 120");
  });

  it("under-classification: one class gap is MEDIUM, two or more HIGH", () => {
    const one = evaluateLoan(
      loanWithNpaDate("2025-01-01", {
        bankClassification: "SUB_STANDARD",
        bankProvision: 1e9,
      }),
      P,
      AS_ON,
    );
    expect(one.computedClassification).toBe("DOUBTFUL_1");
    expect(one.exceptions).toMatchObject([
      { type: "UNDER_CLASSIFICATION", severity: "MEDIUM" },
    ]);

    const two = evaluateLoan(
      loanWithNpaDate("2023-01-01", {
        bankClassification: "SUB_STANDARD",
        bankProvision: 1e9,
      }),
      P,
      AS_ON,
    );
    expect(two.computedClassification).toBe("DOUBTFUL_2");
    expect(two.exceptions[0].severity).toBe("HIGH");
  });

  it("over-classification is recorded on the position but raises no exception", () => {
    const r = evaluateLoan(
      loan({
        dpd: 10,
        bankClassification: "SUB_STANDARD",
        bankProvision: 10000,
      }),
      P,
      AS_ON,
    );
    expect(r.deviations).toEqual(["OVER_CLASSIFICATION"]);
    expect(r.exceptions).toEqual([]);
  });

  it("shortfall within tolerance is not a deviation; just above is", () => {
    // required 400.00
    expect(
      evaluateLoan(loan({ bankProvision: 399 }), P, AS_ON).deviations,
    ).toEqual([]);
    expect(
      evaluateLoan(loan({ bankProvision: 398.99 }), P, AS_ON).deviations,
    ).toEqual(["PROVISION_SHORTFALL"]);
  });

  it("shortfall at the HIGH threshold is HIGH", () => {
    const r = evaluateLoan(
      loan({
        dpd: 100,
        outstanding: 1000000,
        bankClassification: "SUB_STANDARD",
        bankProvision: 0,
      }),
      P,
      AS_ON,
    );
    expect(r.provisionShortfall).toBe(100000);
    expect(r.exceptions).toMatchObject([
      { type: "PROVISION_SHORTFALL", severity: "HIGH", amount: 100000 },
    ]);
  });

  it("excess provision is never a shortfall", () => {
    const r = evaluateLoan(loan({ bankProvision: 5000 }), P, AS_ON);
    expect(r.provisionShortfall).toBe(0);
  });
});

describe("runIrac", () => {
  const loans: IracLoanInput[] = [
    loan({
      recordId: "r2",
      accountNo: "B002",
      branchId: "b2",
      dpd: 120,
      bankProvision: 0,
    }),
    loan({ recordId: "r1", accountNo: "A001", branchId: "b1" }),
    loan({
      recordId: "r3",
      accountNo: "C003",
      branchId: "b2",
      dpd: 10,
      bankClassification: "SUB_STANDARD",
      bankProvision: 10000,
    }),
  ];

  it("orders positions by account and summarises totals", () => {
    const { positions, summary } = runIrac(loans, P, AS_ON);
    expect(positions.map((p) => p.accountNo)).toEqual(["A001", "B002", "C003"]);
    expect(summary.accounts).toBe(3);
    expect(summary.outstanding).toBe(300000);
    expect(summary.requiredProvision).toBe(400 + 10000 + 400);
    expect(summary.bankProvision).toBe(400 + 0 + 10000);
    // excess on C003 does not offset B002's shortfall
    expect(summary.provisionShortfall).toBe(10000);
    expect(summary.computedNpaAccounts).toBe(1);
    expect(summary.bankNpaAccounts).toBe(1);
    expect(summary.byDeviation).toEqual({
      DELAYED_NPA_RECOGNITION: 1,
      UNDER_CLASSIFICATION: 0,
      OVER_CLASSIFICATION: 1,
      PROVISION_SHORTFALL: 1,
    });
    expect(summary.exceptions).toBe(2);
    expect(summary.byClass.SUB_STANDARD).toEqual({
      computedAccounts: 1,
      bankAccounts: 1,
      computedOutstanding: 100000,
    });
  });

  it("summarises by branch, worst first", () => {
    const { summary } = runIrac(loans, P, AS_ON);
    expect(summary.byBranch).toEqual([
      {
        branchId: "b2",
        accounts: 2,
        outstanding: 200000,
        computedNpaAccounts: 1,
        bankNpaAccounts: 1,
        classificationMismatches: 2,
        provisionShortfall: 10000,
        exceptions: 2,
      },
      {
        branchId: "b1",
        accounts: 1,
        outstanding: 100000,
        computedNpaAccounts: 0,
        bankNpaAccounts: 0,
        classificationMismatches: 0,
        provisionShortfall: 0,
        exceptions: 0,
      },
    ]);
  });

  it("an empty book gives zero totals", () => {
    const { positions, summary } = runIrac([], P, AS_ON);
    expect(positions).toEqual([]);
    expect(summary.accounts).toBe(0);
    expect(summary.byBranch).toEqual([]);
  });

  it("rejects a malformed as-on date", () => {
    expect(() => runIrac(loans, P, "31-03-2026")).toThrow();
  });

  it("is deterministic: same input, same canonical output", () => {
    const a = runIrac(loans, P, AS_ON);
    const b = runIrac([...loans].reverse(), P, AS_ON);
    expect(canonicalEngineOutput(a.positions)).toBe(
      canonicalEngineOutput(b.positions),
    );
  });
});

describe("canonicalEngineInput", () => {
  it("ignores record ids and input order", () => {
    const a = canonicalEngineInput(
      [loan({ recordId: "x" }), loan({ recordId: "y", accountNo: "Z9" })],
      AS_ON,
    );
    const b = canonicalEngineInput(
      [loan({ recordId: "q", accountNo: "Z9" }), loan({ recordId: "p" })],
      AS_ON,
    );
    expect(a).toBe(b);
  });

  it("changes with any loan value or the as-on date", () => {
    const base = canonicalEngineInput([loan()], AS_ON);
    expect(
      canonicalEngineInput([loan({ bankProvision: 400.01 })], AS_ON),
    ).not.toBe(base);
    expect(canonicalEngineInput([loan()], "2026-04-01")).not.toBe(base);
  });
});
