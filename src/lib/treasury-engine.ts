/**
 * Treasury limit engine — M17 Investment & Treasury Audit Controls and
 * inter-bank exposure monitoring (RBIAS SDD v3.0 pp. 62, 66).
 *
 * Pure: takes values, returns values. No Prisma, no clock. Amounts are plain
 * numbers in rupees; every comparison that can tip on a paisa runs in integer
 * paise. Every limit is a tenant parameter (TreasuryLimitConfig); nothing
 * here hard-codes a regulatory figure except DEFAULT_TREASURY_LIMITS.
 */

export type LimitBasis = "TOTAL_DEPOSITS" | "NET_WORTH";

export const LIMIT_BASES: readonly LimitBasis[] = [
  "TOTAL_DEPOSITS",
  "NET_WORTH",
];

export interface TreasuryLimits {
  /** Max share (%) of one broker in the financial year's total deal volume. */
  brokerSharePct: number;
  /** Non-SLR book value cap, % of total deposits. */
  nonSlrCapPct: number;
  /** Lowest acceptable external rating for a non-SLR holding. */
  nonSlrMinRating: string;
  /** HTM book value ceiling, % of total investments (book value). */
  htmCeilingPct: number;
  singleBankPct: number;
  singleBankBasis: LimitBasis;
  aggregateInterbankPct: number;
  aggregateInterbankBasis: LimitBasis;
  ucbToUcbPct: number;
  ucbToUcbBasis: LimitBasis;
  /** Provision expected (%) on exposure to banks under RBI directions. */
  weakBankProvisionPct: number;
}

/**
 * Seed values for a tenant that has not configured its limits.
 *
 * THE BANK MUST CONFIRM EVERY FIGURE BELOW AGAINST CURRENT RBI GUIDELINES
 * before relying on a breach flag. They are placeholders taken from the
 * RBIAS SDD (broker 5% of annual volume; non-SLR 10% of deposits; inter-bank
 * 20% aggregate and 5% per bank of deposits). The HTM ceiling, the UCB-to-UCB
 * limit and the weak-bank provision have no figure in the SDD and are
 * illustrative only.
 */
export const DEFAULT_TREASURY_LIMITS: TreasuryLimits = {
  brokerSharePct: 5,
  nonSlrCapPct: 10,
  nonSlrMinRating: "A",
  htmCeilingPct: 25,
  singleBankPct: 5,
  singleBankBasis: "TOTAL_DEPOSITS",
  aggregateInterbankPct: 20,
  aggregateInterbankBasis: "TOTAL_DEPOSITS",
  ucbToUcbPct: 10,
  ucbToUcbBasis: "NET_WORTH",
  weakBankProvisionPct: 100,
};

// ─── arithmetic helpers ─────────────────────────────────────────────────────

/** Rupees → integer paise. */
export function toPaise(amount: number): number {
  return Math.round(amount * 100);
}

function fromPaise(paise: number): number {
  return paise / 100;
}

function sumPaise(values: number[]): number {
  return values.reduce((acc, v) => acc + toPaise(v), 0);
}

/** value as % of base, rounded to 2 dp; null when the base is not positive. */
export function percentOf(value: number, base: number): number | null {
  if (!(base > 0)) return null;
  return Math.round((value / base) * 10000) / 100;
}

/** The rupee limit a percentage of a basis amounts to (rounded to paise). */
export function limitAmount(
  pct: number,
  basis: LimitBasis,
  base: BalanceBase,
): number | null {
  const amount = basis === "NET_WORTH" ? base.netWorth : base.totalDeposits;
  if (amount === null || !(amount > 0)) return null;
  return fromPaise(Math.round((toPaise(amount) * pct) / 100));
}

export interface BalanceBase {
  totalDeposits: number | null;
  netWorth: number | null;
}

// ─── financial year ─────────────────────────────────────────────────────────

/** Indian FY (Apr–Mar) containing `date`, from its UTC calendar date. */
export function financialYearOf(date: Date): {
  startYear: number;
  label: string;
  start: Date;
  end: Date;
} {
  const month = date.getUTCMonth();
  const startYear =
    month < 3 ? date.getUTCFullYear() - 1 : date.getUTCFullYear();
  return {
    startYear,
    label: `FY ${startYear}-${String(startYear + 1).slice(2)}`,
    start: new Date(Date.UTC(startYear, 3, 1)),
    end: new Date(Date.UTC(startYear + 1, 2, 31)),
  };
}

/**
 * Register period: FY start year and FY quarter, "2026-Q3" = Oct–Dec 2026
 * (Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar of the following year).
 */
export function isRegisterPeriod(value: string): boolean {
  return /^\d{4}-Q[1-4]$/.test(value);
}

/** The register period containing `date` (UTC calendar date). */
export function registerPeriodOf(date: Date): string {
  const { startYear } = financialYearOf(date);
  const month = date.getUTCMonth();
  const quarter = month >= 3 ? Math.floor((month - 3) / 3) + 1 : 4;
  return `${startYear}-Q${quarter}`;
}

/** "2026-Q3" → "Q3 FY 2026-27 (Oct–Dec)". Unknown shapes pass through. */
export function describeRegisterPeriod(period: string): string {
  const m = period.match(/^(\d{4})-Q([1-4])$/);
  if (!m) return period;
  const start = Number(m[1]);
  const months = ["Apr–Jun", "Jul–Sep", "Oct–Dec", "Jan–Mar"][Number(m[2]) - 1];
  return `Q${m[2]} FY ${start}-${String(start + 1).slice(2)} (${months})`;
}

// ─── ratings ────────────────────────────────────────────────────────────────

const RATING_LADDER = [
  "AAA",
  "AA+",
  "AA",
  "AA-",
  "A+",
  "A",
  "A-",
  "BBB+",
  "BBB",
  "BBB-",
  "BB+",
  "BB",
  "BB-",
  "B+",
  "B",
  "B-",
  "C",
  "D",
] as const;

/** Strip agency prefixes and suffixes: "CRISIL AA+ (SO)" → "AA+". */
export function normaliseRating(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw
    .toUpperCase()
    .match(/\b(AAA|AA[+-]?|A[+-]?|BBB[+-]?|BB[+-]?|B[+-]?|C|D)(?=$|[\s(])/);
  return match ? match[1] : null;
}

/** True when `rating` is at or above `minimum`. Unrated never qualifies. */
export function isRatingAtLeast(
  rating: string | null | undefined,
  minimum: string,
): boolean {
  const r = normaliseRating(rating);
  const m = normaliseRating(minimum);
  if (!r || !m) return false;
  return (
    RATING_LADDER.indexOf(r as (typeof RATING_LADDER)[number]) <=
    RATING_LADDER.indexOf(m as (typeof RATING_LADDER)[number])
  );
}

// ─── investment portfolio checks ────────────────────────────────────────────

export interface HoldingInput {
  id: string;
  securityName: string | null;
  isin: string | null;
  securityType: string; // "SLR" | "NON_SLR" | ...
  classification: string; // "HTM" | "AFS" | "HFT"
  bookValue: number;
  rating: string | null;
}

export interface NonSlrResult {
  nonSlrBook: number;
  totalDeposits: number | null;
  capAmount: number | null;
  usedPct: number | null;
  /** True when the base is known and non-SLR book exceeds the cap. */
  breached: boolean;
  /** Non-SLR holdings below the minimum rating or unrated. */
  ratingExceptions: { id: string; label: string; rating: string | null }[];
}

export function evaluateNonSlrCap(
  holdings: HoldingInput[],
  totalDeposits: number | null,
  limits: Pick<TreasuryLimits, "nonSlrCapPct" | "nonSlrMinRating">,
): NonSlrResult {
  const nonSlr = holdings.filter((h) => h.securityType !== "SLR");
  const bookPaise = sumPaise(nonSlr.map((h) => h.bookValue));
  const capAmount = limitAmount(limits.nonSlrCapPct, "TOTAL_DEPOSITS", {
    totalDeposits,
    netWorth: null,
  });
  return {
    nonSlrBook: fromPaise(bookPaise),
    totalDeposits,
    capAmount,
    usedPct: totalDeposits
      ? percentOf(fromPaise(bookPaise), totalDeposits)
      : null,
    breached: capAmount !== null && bookPaise > toPaise(capAmount),
    ratingExceptions: nonSlr
      .filter((h) => !isRatingAtLeast(h.rating, limits.nonSlrMinRating))
      .map((h) => ({
        id: h.id,
        label: h.securityName ?? h.isin ?? h.id,
        rating: h.rating,
      })),
  };
}

export interface HtmResult {
  htmBook: number;
  totalBook: number;
  htmPct: number | null;
  ceilingPct: number;
  breached: boolean;
  byCategory: Record<"HTM" | "AFS" | "HFT" | "OTHER", number>;
}

export function evaluateHtmCeiling(
  holdings: HoldingInput[],
  limits: Pick<TreasuryLimits, "htmCeilingPct">,
): HtmResult {
  const paise = { HTM: 0, AFS: 0, HFT: 0, OTHER: 0 };
  for (const h of holdings) {
    const key =
      h.classification === "HTM" ||
      h.classification === "AFS" ||
      h.classification === "HFT"
        ? h.classification
        : "OTHER";
    paise[key] += toPaise(h.bookValue);
  }
  const totalPaise = paise.HTM + paise.AFS + paise.HFT + paise.OTHER;
  return {
    htmBook: fromPaise(paise.HTM),
    totalBook: fromPaise(totalPaise),
    htmPct: percentOf(paise.HTM, totalPaise),
    ceilingPct: limits.htmCeilingPct,
    // HTM × 100 > ceiling × total, in integer paise.
    breached:
      totalPaise > 0 && paise.HTM * 100 > limits.htmCeilingPct * totalPaise,
    byCategory: {
      HTM: fromPaise(paise.HTM),
      AFS: fromPaise(paise.AFS),
      HFT: fromPaise(paise.HFT),
      OTHER: fromPaise(paise.OTHER),
    },
  };
}

// ─── broker intermediation ──────────────────────────────────────────────────

export interface DealInput {
  dealDate: Date;
  amount: number;
  brokerName: string | null;
  counterpartyType: string; // "BANK" | "OTHER"
}

export interface BrokerApproval {
  name: string;
  approvedOn: Date;
  validUntil: Date | null;
  active: boolean;
}

export interface BrokerShareRow {
  brokerName: string;
  volume: number;
  dealCount: number;
  sharePct: number | null;
  overLimit: boolean;
  /** Deals placed with this broker on a date it was not approved. */
  unapprovedDeals: number;
  /** Broker intermediation in inter-bank deals (not permitted). */
  interbankDeals: number;
  breached: boolean;
}

export interface BrokerShareResult {
  totalVolume: number;
  directVolume: number;
  limitPct: number;
  rows: BrokerShareRow[];
}

function brokerKey(name: string): string {
  return name.trim().toUpperCase();
}

function isApprovedOn(
  approvals: Map<string, BrokerApproval>,
  name: string,
  date: Date,
): boolean {
  const approval = approvals.get(brokerKey(name));
  if (!approval) return false;
  // A withdrawn approval with an end date still covers deals before it.
  if (!approval.active && !approval.validUntil) return false;
  if (date.getTime() < approval.approvedOn.getTime()) return false;
  if (approval.validUntil && date.getTime() > approval.validUntil.getTime()) {
    return false;
  }
  return true;
}

/**
 * Per-broker share of the period's total deal volume (purchases and sales,
 * direct deals included in the denominator). The caller passes deals of one
 * financial year.
 */
export function evaluateBrokerShares(
  deals: DealInput[],
  approvedBrokers: BrokerApproval[],
  limits: Pick<TreasuryLimits, "brokerSharePct">,
): BrokerShareResult {
  const approvals = new Map(approvedBrokers.map((b) => [brokerKey(b.name), b]));
  const totalPaise = sumPaise(deals.map((d) => d.amount));
  let directPaise = 0;
  const acc = new Map<
    string,
    {
      name: string;
      paise: number;
      count: number;
      unapproved: number;
      interbank: number;
    }
  >();

  for (const d of deals) {
    const name = d.brokerName?.trim();
    if (!name) {
      directPaise += toPaise(d.amount);
      continue;
    }
    const key = brokerKey(name);
    const row = acc.get(key) ?? {
      name,
      paise: 0,
      count: 0,
      unapproved: 0,
      interbank: 0,
    };
    row.paise += toPaise(d.amount);
    row.count += 1;
    if (!isApprovedOn(approvals, name, d.dealDate)) row.unapproved += 1;
    if (d.counterpartyType === "BANK") row.interbank += 1;
    acc.set(key, row);
  }

  const rows: BrokerShareRow[] = [...acc.values()]
    .map((r) => {
      const overLimit =
        totalPaise > 0 && r.paise * 100 > limits.brokerSharePct * totalPaise;
      return {
        brokerName: r.name,
        volume: fromPaise(r.paise),
        dealCount: r.count,
        sharePct: percentOf(r.paise, totalPaise),
        overLimit,
        unapprovedDeals: r.unapproved,
        interbankDeals: r.interbank,
        breached: overLimit || r.unapproved > 0 || r.interbank > 0,
      };
    })
    .sort((a, b) => b.volume - a.volume);

  return {
    totalVolume: fromPaise(totalPaise),
    directVolume: fromPaise(directPaise),
    limitPct: limits.brokerSharePct,
    rows,
  };
}

// ─── SGL / CSGL reconciliation ──────────────────────────────────────────────

export type ReconStatus =
  "MATCHED" | "DIFFERENCE" | "REGISTER_ONLY" | "STATEMENT_ONLY";

export interface ReconLine {
  isin: string;
  registerFace: number | null;
  statementFace: number | null;
  /** register − statement, rupees. */
  difference: number;
  status: ReconStatus;
}

export interface ReconResult {
  lines: ReconLine[];
  matchedCount: number;
  differenceCount: number;
  registerOnlyCount: number;
  statementOnlyCount: number;
}

function totalsByIsin(
  rows: { isin: string; faceValue: number }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const isin = r.isin.trim().toUpperCase();
    if (!isin) continue;
    out.set(isin, (out.get(isin) ?? 0) + toPaise(r.faceValue));
  }
  return out;
}

/**
 * Match register holdings against a custodian / RBI statement by ISIN, face
 * values summed per ISIN on each side. Lines are ordered exceptions first.
 */
export function reconcileHoldings(
  register: { isin: string; faceValue: number }[],
  statement: { isin: string; faceValue: number }[],
): ReconResult {
  const reg = totalsByIsin(register);
  const stmt = totalsByIsin(statement);
  const isins = [...new Set([...reg.keys(), ...stmt.keys()])].sort();

  const lines: ReconLine[] = isins.map((isin) => {
    const r = reg.get(isin);
    const s = stmt.get(isin);
    if (r === undefined) {
      return {
        isin,
        registerFace: null,
        statementFace: fromPaise(s!),
        difference: fromPaise(-s!),
        status: "STATEMENT_ONLY",
      };
    }
    if (s === undefined) {
      return {
        isin,
        registerFace: fromPaise(r),
        statementFace: null,
        difference: fromPaise(r),
        status: "REGISTER_ONLY",
      };
    }
    return {
      isin,
      registerFace: fromPaise(r),
      statementFace: fromPaise(s),
      difference: fromPaise(r - s),
      status: r === s ? "MATCHED" : "DIFFERENCE",
    };
  });

  const order: Record<ReconStatus, number> = {
    DIFFERENCE: 0,
    REGISTER_ONLY: 1,
    STATEMENT_ONLY: 2,
    MATCHED: 3,
  };
  lines.sort((a, b) => order[a.status] - order[b.status]);

  const count = (s: ReconStatus) => lines.filter((l) => l.status === s).length;
  return {
    lines,
    matchedCount: count("MATCHED"),
    differenceCount: count("DIFFERENCE"),
    registerOnlyCount: count("REGISTER_ONLY"),
    statementOnlyCount: count("STATEMENT_ONLY"),
  };
}

// ─── inter-bank exposure ────────────────────────────────────────────────────

export interface ExposureInput {
  counterpartyId: string;
  counterpartyName: string;
  bankType: string; // "UCB" counts toward the UCB-to-UCB limit
  underRbiDirections: boolean;
  amount: number;
  provisionHeld: number;
}

export type InterbankBreachKind =
  "SINGLE_BANK" | "AGGREGATE" | "UCB_TO_UCB" | "WEAK_BANK_PROVISION";

export interface InterbankBreach {
  kind: InterbankBreachKind;
  subject: string;
  amount: number;
  limit: number;
}

export interface CounterpartyExposureRow {
  counterpartyId: string;
  counterpartyName: string;
  bankType: string;
  underRbiDirections: boolean;
  exposure: number;
  pctOfBasis: number | null;
  singleLimit: number | null;
  overSingleLimit: boolean;
  provisionHeld: number;
  provisionRequired: number;
  provisionShortfall: number;
}

export interface InterbankResult {
  rows: CounterpartyExposureRow[];
  aggregate: { exposure: number; limit: number | null; breached: boolean };
  ucbToUcb: { exposure: number; limit: number | null; breached: boolean };
  weakBankExposure: number;
  breaches: InterbankBreach[];
  /** Limits that could not be evaluated because their basis is missing. */
  missingBasis: InterbankBreachKind[];
}

function basisAmount(basis: LimitBasis, base: BalanceBase): number | null {
  return basis === "NET_WORTH" ? base.netWorth : base.totalDeposits;
}

/**
 * Exposure per counterparty (summed across instruments) against the single-
 * bank limit, plus the aggregate and UCB-to-UCB limits and the provision
 * expected on exposure to banks under RBI directions.
 */
export function evaluateInterbankExposure(
  exposures: ExposureInput[],
  base: BalanceBase,
  limits: Pick<
    TreasuryLimits,
    | "singleBankPct"
    | "singleBankBasis"
    | "aggregateInterbankPct"
    | "aggregateInterbankBasis"
    | "ucbToUcbPct"
    | "ucbToUcbBasis"
    | "weakBankProvisionPct"
  >,
): InterbankResult {
  const singleLimit = limitAmount(
    limits.singleBankPct,
    limits.singleBankBasis,
    base,
  );
  const aggregateLimit = limitAmount(
    limits.aggregateInterbankPct,
    limits.aggregateInterbankBasis,
    base,
  );
  const ucbLimit = limitAmount(limits.ucbToUcbPct, limits.ucbToUcbBasis, base);
  const singleBasis = basisAmount(limits.singleBankBasis, base);

  const grouped = new Map<
    string,
    {
      input: ExposureInput;
      paise: number;
      provisionPaise: number;
    }
  >();
  for (const e of exposures) {
    const g = grouped.get(e.counterpartyId) ?? {
      input: e,
      paise: 0,
      provisionPaise: 0,
    };
    g.paise += toPaise(e.amount);
    g.provisionPaise += toPaise(e.provisionHeld);
    grouped.set(e.counterpartyId, g);
  }

  const breaches: InterbankBreach[] = [];
  let totalPaise = 0;
  let ucbPaise = 0;
  let weakPaise = 0;

  const rows: CounterpartyExposureRow[] = [...grouped.values()]
    .map(({ input, paise, provisionPaise }) => {
      totalPaise += paise;
      if (input.bankType === "UCB") ucbPaise += paise;
      const requiredPaise = input.underRbiDirections
        ? Math.round((paise * limits.weakBankProvisionPct) / 100)
        : 0;
      if (input.underRbiDirections) weakPaise += paise;
      const shortfallPaise = Math.max(0, requiredPaise - provisionPaise);
      const overSingle = singleLimit !== null && paise > toPaise(singleLimit);
      if (overSingle) {
        breaches.push({
          kind: "SINGLE_BANK",
          subject: input.counterpartyName,
          amount: fromPaise(paise),
          limit: singleLimit,
        });
      }
      if (shortfallPaise > 0) {
        breaches.push({
          kind: "WEAK_BANK_PROVISION",
          subject: input.counterpartyName,
          amount: fromPaise(provisionPaise),
          limit: fromPaise(requiredPaise),
        });
      }
      return {
        counterpartyId: input.counterpartyId,
        counterpartyName: input.counterpartyName,
        bankType: input.bankType,
        underRbiDirections: input.underRbiDirections,
        exposure: fromPaise(paise),
        pctOfBasis: singleBasis
          ? percentOf(fromPaise(paise), singleBasis)
          : null,
        singleLimit,
        overSingleLimit: overSingle,
        provisionHeld: fromPaise(provisionPaise),
        provisionRequired: fromPaise(requiredPaise),
        provisionShortfall: fromPaise(shortfallPaise),
      };
    })
    .sort((a, b) => b.exposure - a.exposure);

  const aggregateBreached =
    aggregateLimit !== null && totalPaise > toPaise(aggregateLimit);
  if (aggregateBreached) {
    breaches.push({
      kind: "AGGREGATE",
      subject: "All counterparty banks",
      amount: fromPaise(totalPaise),
      limit: aggregateLimit,
    });
  }
  const ucbBreached = ucbLimit !== null && ucbPaise > toPaise(ucbLimit);
  if (ucbBreached) {
    breaches.push({
      kind: "UCB_TO_UCB",
      subject: "Urban co-operative banks",
      amount: fromPaise(ucbPaise),
      limit: ucbLimit,
    });
  }

  const missingBasis: InterbankBreachKind[] = [];
  if (singleLimit === null) missingBasis.push("SINGLE_BANK");
  if (aggregateLimit === null) missingBasis.push("AGGREGATE");
  if (ucbLimit === null) missingBasis.push("UCB_TO_UCB");

  return {
    rows,
    aggregate: {
      exposure: fromPaise(totalPaise),
      limit: aggregateLimit,
      breached: aggregateBreached,
    },
    ucbToUcb: {
      exposure: fromPaise(ucbPaise),
      limit: ucbLimit,
      breached: ucbBreached,
    },
    weakBankExposure: fromPaise(weakPaise),
    breaches,
    missingBasis,
  };
}

// ─── limit configuration validation ─────────────────────────────────────────

/** Returns an error message, or null when the limits are usable. */
export function validateLimits(limits: TreasuryLimits): string | null {
  const pcts: [string, number][] = [
    ["Broker share", limits.brokerSharePct],
    ["Non-SLR cap", limits.nonSlrCapPct],
    ["HTM ceiling", limits.htmCeilingPct],
    ["Single-bank limit", limits.singleBankPct],
    ["Aggregate inter-bank limit", limits.aggregateInterbankPct],
    ["UCB-to-UCB limit", limits.ucbToUcbPct],
    ["Weak-bank provision", limits.weakBankProvisionPct],
  ];
  for (const [label, value] of pcts) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      return `${label} must be a percentage between 0 and 100.`;
    }
  }
  for (const basis of [
    limits.singleBankBasis,
    limits.aggregateInterbankBasis,
    limits.ucbToUcbBasis,
  ]) {
    if (!LIMIT_BASES.includes(basis)) return "Unknown limit basis.";
  }
  if (!normaliseRating(limits.nonSlrMinRating)) {
    return "Minimum non-SLR rating must be a rating such as AA or A-.";
  }
  if (
    limits.singleBankPct > limits.aggregateInterbankPct &&
    limits.singleBankBasis === limits.aggregateInterbankBasis
  ) {
    return "The single-bank limit cannot exceed the aggregate inter-bank limit.";
  }
  return null;
}
