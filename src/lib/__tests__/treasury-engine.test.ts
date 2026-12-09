import { describe, it, expect } from "vitest";
import {
  DEFAULT_TREASURY_LIMITS,
  evaluateBrokerShares,
  evaluateHtmCeiling,
  evaluateInterbankExposure,
  evaluateNonSlrCap,
  describeRegisterPeriod,
  financialYearOf,
  isRegisterPeriod,
  registerPeriodOf,
  isRatingAtLeast,
  limitAmount,
  normaliseRating,
  percentOf,
  reconcileHoldings,
  validateLimits,
  type DealInput,
  type ExposureInput,
  type HoldingInput,
} from "@/lib/treasury-engine";

const L = DEFAULT_TREASURY_LIMITS;

function holding(over: Partial<HoldingInput>): HoldingInput {
  return {
    id: over.id ?? "h",
    securityName: over.securityName ?? null,
    isin: over.isin ?? null,
    securityType: over.securityType ?? "SLR",
    classification: over.classification ?? "AFS",
    bookValue: over.bookValue ?? 0,
    rating: over.rating ?? null,
  };
}

describe("percentOf / limitAmount", () => {
  it("returns null for a missing or zero base", () => {
    expect(percentOf(10, 0)).toBeNull();
    expect(
      limitAmount(5, "TOTAL_DEPOSITS", { totalDeposits: null, netWorth: 10 }),
    ).toBeNull();
  });

  it("uses the chosen basis", () => {
    const base = { totalDeposits: 1_000_000, netWorth: 200_000 };
    expect(limitAmount(5, "TOTAL_DEPOSITS", base)).toBe(50_000);
    expect(limitAmount(5, "NET_WORTH", base)).toBe(10_000);
  });
});

describe("financialYearOf", () => {
  it("puts March in the previous FY and April in the new one", () => {
    expect(financialYearOf(new Date("2027-03-31T00:00:00Z")).label).toBe(
      "FY 2026-27",
    );
    expect(financialYearOf(new Date("2026-04-01T00:00:00Z")).label).toBe(
      "FY 2026-27",
    );
    expect(financialYearOf(new Date("2026-03-31T00:00:00Z")).startYear).toBe(
      2025,
    );
  });
});

describe("ratings", () => {
  it("normalises agency strings", () => {
    expect(normaliseRating("CRISIL AA+ (SO)")).toBe("AA+");
    expect(normaliseRating("ICRA A-")).toBe("A-");
    expect(normaliseRating("unrated")).toBeNull();
  });

  it("compares on the ladder; unrated never qualifies", () => {
    expect(isRatingAtLeast("AA", "A")).toBe(true);
    expect(isRatingAtLeast("A", "A")).toBe(true);
    expect(isRatingAtLeast("A-", "A")).toBe(false);
    expect(isRatingAtLeast("BBB+", "A")).toBe(false);
    expect(isRatingAtLeast(null, "A")).toBe(false);
  });
});

describe("evaluateNonSlrCap", () => {
  const holdings = [
    holding({ id: "g", securityType: "SLR", bookValue: 900 }),
    holding({ id: "b1", securityType: "NON_SLR", bookValue: 60, rating: "AA" }),
    holding({
      id: "b2",
      securityType: "NON_SLR",
      bookValue: 41,
      rating: "BBB",
    }),
  ];

  it("flags a breach above 10% of deposits", () => {
    const r = evaluateNonSlrCap(holdings, 1000, L);
    expect(r.nonSlrBook).toBe(101);
    expect(r.capAmount).toBe(100);
    expect(r.breached).toBe(true);
    expect(r.usedPct).toBe(10.1);
  });

  it("does not breach exactly at the cap", () => {
    const r = evaluateNonSlrCap(holdings, 1010, L);
    expect(r.breached).toBe(false);
  });

  it("lists holdings below the minimum rating", () => {
    const r = evaluateNonSlrCap(holdings, 5000, L);
    expect(r.ratingExceptions.map((x) => x.id)).toEqual(["b2"]);
  });

  it("cannot breach without a deposit base", () => {
    const r = evaluateNonSlrCap(holdings, null, L);
    expect(r.capAmount).toBeNull();
    expect(r.breached).toBe(false);
  });
});

describe("evaluateHtmCeiling", () => {
  it("compares HTM book with total book", () => {
    const r = evaluateHtmCeiling(
      [
        holding({ classification: "HTM", bookValue: 30 }),
        holding({ classification: "AFS", bookValue: 50 }),
        holding({ classification: "HFT", bookValue: 20 }),
      ],
      { htmCeilingPct: 25 },
    );
    expect(r.htmPct).toBe(30);
    expect(r.breached).toBe(true);
    expect(r.byCategory).toEqual({ HTM: 30, AFS: 50, HFT: 20, OTHER: 0 });
  });

  it("is not breached at the ceiling or with an empty book", () => {
    expect(
      evaluateHtmCeiling(
        [
          holding({ classification: "HTM", bookValue: 25 }),
          holding({ classification: "AFS", bookValue: 75 }),
        ],
        { htmCeilingPct: 25 },
      ).breached,
    ).toBe(false);
    expect(evaluateHtmCeiling([], { htmCeilingPct: 25 }).breached).toBe(false);
  });
});

describe("evaluateBrokerShares", () => {
  const d = (
    amount: number,
    brokerName: string | null,
    counterpartyType = "OTHER",
    date = "2026-06-01",
  ): DealInput => ({
    dealDate: new Date(`${date}T00:00:00Z`),
    amount,
    brokerName,
    counterpartyType,
  });
  const approved = [
    {
      name: "Alpha Securities",
      approvedOn: new Date("2026-04-01T00:00:00Z"),
      validUntil: null,
      active: true,
    },
    {
      name: "Beta Brokers",
      approvedOn: new Date("2026-04-01T00:00:00Z"),
      validUntil: new Date("2026-05-31T00:00:00Z"),
      active: true,
    },
  ];

  it("measures each broker against total volume, direct deals included", () => {
    const r = evaluateBrokerShares(
      [d(940, null), d(50, "Alpha Securities"), d(10, "alpha securities")],
      approved,
      L,
    );
    expect(r.totalVolume).toBe(1000);
    expect(r.directVolume).toBe(940);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].sharePct).toBe(6);
    expect(r.rows[0].overLimit).toBe(true);
    expect(r.rows[0].breached).toBe(true);
  });

  it("allows exactly the limit", () => {
    const r = evaluateBrokerShares(
      [d(950, null), d(50, "Alpha Securities")],
      approved,
      L,
    );
    expect(r.rows[0].overLimit).toBe(false);
    expect(r.rows[0].breached).toBe(false);
  });

  it("flags deals with an unlisted or expired broker", () => {
    const r = evaluateBrokerShares(
      [
        d(9800, null),
        d(10, "Gamma"),
        d(10, "Beta Brokers", "OTHER", "2026-07-01"),
      ],
      approved,
      L,
    );
    const gamma = r.rows.find((x) => x.brokerName === "Gamma")!;
    const beta = r.rows.find((x) => x.brokerName === "Beta Brokers")!;
    expect(gamma.unapprovedDeals).toBe(1);
    expect(beta.unapprovedDeals).toBe(1);
    expect(gamma.breached && beta.breached).toBe(true);
  });

  it("keeps deals before a withdrawal date approved", () => {
    const withdrawn = [
      {
        name: "Alpha Securities",
        approvedOn: new Date("2026-04-01T00:00:00Z"),
        validUntil: new Date("2026-06-30T00:00:00Z"),
        active: false,
      },
    ];
    const r = evaluateBrokerShares(
      [
        d(9980, null),
        d(10, "Alpha Securities", "OTHER", "2026-06-15"),
        d(10, "Alpha Securities", "OTHER", "2026-07-15"),
      ],
      withdrawn,
      L,
    );
    expect(r.rows[0].unapprovedDeals).toBe(1);
    const openEnded = evaluateBrokerShares(
      [d(9990, null), d(10, "Alpha Securities", "OTHER", "2026-06-15")],
      [{ ...withdrawn[0], validUntil: null }],
      L,
    );
    expect(openEnded.rows[0].unapprovedDeals).toBe(1);
  });

  it("flags broker intermediation in an inter-bank deal", () => {
    const r = evaluateBrokerShares(
      [d(9990, null), d(10, "Alpha Securities", "BANK")],
      approved,
      L,
    );
    expect(r.rows[0].interbankDeals).toBe(1);
    expect(r.rows[0].breached).toBe(true);
  });

  it("handles an empty year", () => {
    const r = evaluateBrokerShares([], approved, L);
    expect(r.totalVolume).toBe(0);
    expect(r.rows).toEqual([]);
  });
});

describe("reconcileHoldings", () => {
  it("classifies matched, difference, register-only and statement-only", () => {
    const r = reconcileHoldings(
      [
        { isin: "IN0020200001", faceValue: 100 },
        { isin: "in0020200001", faceValue: 50 },
        { isin: "IN0020200002", faceValue: 200 },
        { isin: "IN0020200003", faceValue: 10 },
      ],
      [
        { isin: "IN0020200001", faceValue: 150 },
        { isin: "IN0020200002", faceValue: 199.99 },
        { isin: "IN0020200004", faceValue: 5 },
      ],
    );
    expect(r.matchedCount).toBe(1);
    expect(r.differenceCount).toBe(1);
    expect(r.registerOnlyCount).toBe(1);
    expect(r.statementOnlyCount).toBe(1);
    expect(r.lines.map((l) => l.status)).toEqual([
      "DIFFERENCE",
      "REGISTER_ONLY",
      "STATEMENT_ONLY",
      "MATCHED",
    ]);
    expect(r.lines[0].difference).toBe(0.01);
    expect(r.lines[2].difference).toBe(-5);
  });

  it("matches across float noise in paise", () => {
    const r = reconcileHoldings(
      [
        { isin: "X", faceValue: 0.1 },
        { isin: "X", faceValue: 0.2 },
      ],
      [{ isin: "X", faceValue: 0.3 }],
    );
    expect(r.matchedCount).toBe(1);
  });
});

describe("evaluateInterbankExposure", () => {
  const e = (over: Partial<ExposureInput>): ExposureInput => ({
    counterpartyId: over.counterpartyId ?? "c1",
    counterpartyName: over.counterpartyName ?? "Bank One",
    bankType: over.bankType ?? "COMMERCIAL",
    underRbiDirections: over.underRbiDirections ?? false,
    amount: over.amount ?? 0,
    provisionHeld: over.provisionHeld ?? 0,
  });
  const base = { totalDeposits: 10_000, netWorth: 1_000 };

  it("sums instruments per counterparty and flags the single-bank limit", () => {
    const r = evaluateInterbankExposure(
      [
        e({ counterpartyId: "c1", amount: 300 }),
        e({ counterpartyId: "c1", amount: 201 }),
        e({ counterpartyId: "c2", counterpartyName: "Bank Two", amount: 500 }),
      ],
      base,
      L,
    );
    expect(r.rows[0]).toMatchObject({
      counterpartyId: "c1",
      exposure: 501,
      singleLimit: 500,
      overSingleLimit: true,
    });
    expect(r.rows[1].overSingleLimit).toBe(false);
    expect(r.breaches.map((b) => b.kind)).toEqual(["SINGLE_BANK"]);
  });

  it("flags the aggregate limit", () => {
    const exposures = Array.from({ length: 5 }, (_, i) =>
      e({ counterpartyId: `c${i}`, counterpartyName: `B${i}`, amount: 450 }),
    );
    const r = evaluateInterbankExposure(exposures, base, L);
    expect(r.aggregate).toEqual({
      exposure: 2250,
      limit: 2000,
      breached: true,
    });
  });

  it("measures UCB exposure on its own basis", () => {
    const r = evaluateInterbankExposure(
      [e({ bankType: "UCB", amount: 101 })],
      base,
      L,
    );
    // default UCB-to-UCB: 10% of net worth = 100
    expect(r.ucbToUcb).toEqual({ exposure: 101, limit: 100, breached: true });
    expect(r.breaches.map((b) => b.kind)).toContain("UCB_TO_UCB");
  });

  it("computes the provision shortfall on a bank under RBI directions", () => {
    const r = evaluateInterbankExposure(
      [e({ underRbiDirections: true, amount: 100, provisionHeld: 40 })],
      base,
      { ...L, weakBankProvisionPct: 50 },
    );
    expect(r.rows[0].provisionRequired).toBe(50);
    expect(r.rows[0].provisionShortfall).toBe(10);
    expect(r.weakBankExposure).toBe(100);
    expect(r.breaches.map((b) => b.kind)).toEqual(["WEAK_BANK_PROVISION"]);
  });

  it("measures single-bank and aggregate limits on net worth when so configured", () => {
    const onNetWorth = {
      ...L,
      singleBankBasis: "NET_WORTH" as const,
      aggregateInterbankBasis: "NET_WORTH" as const,
    };
    // net worth 1,000: single 5% = 50, aggregate 20% = 200
    const r = evaluateInterbankExposure(
      [
        e({ counterpartyId: "c1", amount: 51 }),
        e({ counterpartyId: "c2", counterpartyName: "Bank Two", amount: 50 }),
        e({ counterpartyId: "c3", counterpartyName: "Bank Three", amount: 50 }),
        e({ counterpartyId: "c4", counterpartyName: "Bank Four", amount: 50 }),
      ],
      base,
      onNetWorth,
    );
    expect(r.rows[0]).toMatchObject({ singleLimit: 50, overSingleLimit: true });
    expect(r.rows[0].pctOfBasis).toBe(5.1);
    expect(r.aggregate).toEqual({ exposure: 201, limit: 200, breached: true });
    expect(r.breaches.map((b) => b.kind).sort()).toEqual([
      "AGGREGATE",
      "SINGLE_BANK",
    ]);
  });

  it("reports limits it cannot evaluate without a basis", () => {
    const r = evaluateInterbankExposure(
      [e({ amount: 1_000_000 })],
      { totalDeposits: null, netWorth: null },
      L,
    );
    expect(r.breaches).toEqual([]);
    expect(r.missingBasis).toEqual(["SINGLE_BANK", "AGGREGATE", "UCB_TO_UCB"]);
  });
});

describe("validateLimits", () => {
  it("accepts the defaults", () => {
    expect(validateLimits(L)).toBeNull();
  });

  it("rejects out-of-range percentages and bad ratings", () => {
    expect(validateLimits({ ...L, brokerSharePct: 120 })).toMatch(/Broker/);
    expect(validateLimits({ ...L, nonSlrMinRating: "good" })).toMatch(/rating/);
    expect(validateLimits({ ...L, singleBankPct: 30 })).toMatch(/single-bank/);
  });
});

describe("register periods", () => {
  it("maps dates to FY quarters", () => {
    expect(registerPeriodOf(new Date("2026-04-01T00:00:00Z"))).toBe("2026-Q1");
    expect(registerPeriodOf(new Date("2026-12-09T00:00:00Z"))).toBe("2026-Q3");
    expect(registerPeriodOf(new Date("2027-02-15T00:00:00Z"))).toBe("2026-Q4");
  });

  it("validates and describes periods", () => {
    expect(isRegisterPeriod("2026-Q3")).toBe(true);
    expect(isRegisterPeriod("2026-Q5")).toBe(false);
    expect(describeRegisterPeriod("2026-Q4")).toBe("Q4 FY 2026-27 (Jan–Mar)");
  });
});
