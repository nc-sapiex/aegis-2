/**
 * IRAC & Provisioning Engine (SDD M16, p.61).
 *
 * Recomputes RBI Income Recognition, Asset Classification and Provisioning
 * for a UCB's loan book as on a date, and compares the result with the
 * bank's own classification and provision held.
 *
 * Pure: values in, values out. No Prisma, no clock — the as-on date and the
 * parameter set are arguments. Dates are ISO calendar dates ("YYYY-MM-DD")
 * handled in UTC; money is computed in integer paise and returned as rupees
 * rounded to two decimals.
 *
 * Every regulatory number lives in IracParameters, never inline. The shipped
 * defaults are DEFAULT_IRAC_PARAMETERS below.
 */

// ─── Domain types (mirror the Prisma enums of the same names) ───────────────

export const IRAC_CLASSES = [
  "STANDARD",
  "SUB_STANDARD",
  "DOUBTFUL_1",
  "DOUBTFUL_2",
  "DOUBTFUL_3",
  "LOSS",
] as const;
export type IracAssetClass = (typeof IRAC_CLASSES)[number];

export const IRAC_FACILITY_TYPES = [
  "TERM_LOAN",
  "CC_OD",
  "BILLS",
  "AGRI_SHORT",
  "AGRI_LONG",
] as const;
export type IracFacilityType = (typeof IRAC_FACILITY_TYPES)[number];

export const IRAC_SECTORS = [
  "AGRICULTURE",
  "SME",
  "CRE",
  "CRE_RH",
  "HOUSING",
  "OTHER",
] as const;
export type IracSector = (typeof IRAC_SECTORS)[number];

export const IRAC_DEVIATION_TYPES = [
  "DELAYED_NPA_RECOGNITION",
  "UNDER_CLASSIFICATION",
  "OVER_CLASSIFICATION",
  "PROVISION_SHORTFALL",
] as const;
export type IracDeviationType = (typeof IRAC_DEVIATION_TYPES)[number];

export type IracSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export const IRAC_CLASS_LABEL: Record<IracAssetClass, string> = {
  STANDARD: "Standard",
  SUB_STANDARD: "Sub-standard",
  DOUBTFUL_1: "Doubtful D1",
  DOUBTFUL_2: "Doubtful D2",
  DOUBTFUL_3: "Doubtful D3",
  LOSS: "Loss",
};

export const IRAC_DEVIATION_LABEL: Record<IracDeviationType, string> = {
  DELAYED_NPA_RECOGNITION: "Delayed NPA recognition",
  UNDER_CLASSIFICATION: "Under-classification",
  OVER_CLASSIFICATION: "Over-classification",
  PROVISION_SHORTFALL: "Provision shortfall",
};

/** Provisioning rate pair for a class with a secured and an unsecured portion. */
export interface PortionRates {
  /** % of the secured portion (outstanding covered by realisable security). */
  securedPct: number;
  /** % of the unsecured portion (outstanding above realisable security). */
  unsecuredPct: number;
}

export interface IracParameters {
  /** An account is NPA when days past due exceed this, per facility type. */
  npaOverdueDays: Record<IracFacilityType, number>;
  /** Sub-standard while NPA for at most this many months. */
  substandardMaxMonths: number;
  /** Doubtful D1 while in the doubtful category for at most this many months. */
  doubtfulD1MaxMonths: number;
  /** Doubtful D2 while in the doubtful category for at most this many months; D3 after. */
  doubtfulD2MaxMonths: number;
  /**
   * An NPA whose realisable security is above zero but below this % of
   * outstanding is Loss (erosion of security). Set to 0 to disable.
   */
  lossSecurityErosionPct: number;
  provisionPct: {
    /** Standard-asset provision on outstanding, by sector. */
    standard: Record<IracSector, number>;
    subStandard: PortionRates;
    doubtful1: PortionRates;
    doubtful2: PortionRates;
    doubtful3: PortionRates;
    /** % of outstanding. */
    loss: number;
  };
  /** Shortfalls at or under this many rupees are rounding, not deviations. */
  provisionToleranceRupees: number;
  /** A provision shortfall at or above this many rupees is HIGH severity. */
  highSeverityShortfallRupees: number;
}

/**
 * Shipped defaults.
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │ THE BANK MUST CONFIRM EVERY VALUE BELOW AGAINST THE CURRENT RBI       │
 * │ MASTER CIRCULAR ON INCOME RECOGNITION, ASSET CLASSIFICATION,          │
 * │ PROVISIONING AND OTHER RELATED MATTERS FOR UCBs BEFORE RELYING ON A   │
 * │ RUN. They are a starting point, not regulatory advice. Until the bank │
 * │ publishes its own parameter version (version 1+), runs record         │
 * │ parameter version 0 and the IRAC pages say the defaults are           │
 * │ unconfirmed.                                                          │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * - 90 days past due → NPA for term loans, CC/OD (out of order) and bills.
 * - Agricultural advances follow crop seasons (two seasons for short-
 *   duration crops, one for long-duration). The day counts here are
 *   placeholders: set them from the State Level Bankers' Committee crop
 *   calendar for the bank's area of operation.
 * - Sub-standard: NPA up to 12 months. Doubtful D1: up to 1 year in the
 *   doubtful category; D2: 1–3 years; D3: more than 3 years.
 * - Loss: realisable security under 10% of outstanding.
 * - Provisions: standard assets 0.25% (agriculture, SME), 1.00% (CRE),
 *   0.75% (CRE-RH), 0.40% (others incl. housing); sub-standard 10%;
 *   doubtful secured portion 20% / 30% / 100% (D1/D2/D3) and unsecured
 *   portion 100%; loss 100%.
 */
export const DEFAULT_IRAC_PARAMETERS: IracParameters = {
  npaOverdueDays: {
    TERM_LOAN: 90,
    CC_OD: 90,
    BILLS: 90,
    AGRI_SHORT: 365, // placeholder: two crop seasons
    AGRI_LONG: 365, // placeholder: one crop season
  },
  substandardMaxMonths: 12,
  doubtfulD1MaxMonths: 12,
  doubtfulD2MaxMonths: 36,
  lossSecurityErosionPct: 10,
  provisionPct: {
    standard: {
      AGRICULTURE: 0.25,
      SME: 0.25,
      CRE: 1.0,
      CRE_RH: 0.75,
      HOUSING: 0.4,
      OTHER: 0.4,
    },
    subStandard: { securedPct: 10, unsecuredPct: 10 },
    doubtful1: { securedPct: 20, unsecuredPct: 100 },
    doubtful2: { securedPct: 30, unsecuredPct: 100 },
    doubtful3: { securedPct: 100, unsecuredPct: 100 },
    loss: 100,
  },
  provisionToleranceRupees: 1,
  highSeverityShortfallRupees: 100000,
};

// ─── Calendar arithmetic (UTC, ISO dates) ───────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function toUtcMs(iso: string): number {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(ms).toISOString().slice(0, 10);
  if (back !== iso) throw new Error(`Invalid ISO date: ${iso}`);
  return ms;
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  try {
    toUtcMs(value);
    return true;
  } catch {
    return false;
  }
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

export function addDays(iso: string, days: number): string {
  return fromUtcMs(toUtcMs(iso) + days * DAY_MS);
}

/** Calendar months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: string, months: number): string {
  const ms = toUtcMs(iso);
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const targetYear = y + Math.floor(m / 12);
  const targetMonth = ((m % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  return fromUtcMs(Date.UTC(targetYear, targetMonth, day));
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-09-12" → "12 Sep 2026" (DESIGN.md date format). */
export function formatIsoDate(iso: string): string {
  const d = new Date(toUtcMs(iso));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// ─── Money ──────────────────────────────────────────────────────────────────

function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

function fromPaise(paise: number): number {
  return paise / 100;
}

/** paise × pct%, rounded half away from zero to whole paise. */
function pctOfPaise(paise: number, pct: number): number {
  // Basis points keep 0.4% exact (40 bps) instead of 0.4000000001.
  const bps = Math.round(pct * 100);
  return Math.round((paise * bps) / 10_000);
}

// ─── Classification ─────────────────────────────────────────────────────────

export const CLASS_RANK: Record<IracAssetClass, number> = {
  STANDARD: 0,
  SUB_STANDARD: 1,
  DOUBTFUL_1: 2,
  DOUBTFUL_2: 3,
  DOUBTFUL_3: 4,
  LOSS: 5,
};

export function isNpa(cls: IracAssetClass): boolean {
  return cls !== "STANDARD";
}

export interface IracLoanInput {
  /** Stable key for the account within the import (record id). */
  recordId: string;
  branchId: string;
  accountNo: string;
  facilityType: IracFacilityType;
  sector: IracSector;
  outstanding: number;
  /** First unpaid due date / out-of-order date. Wins over dpd when present. */
  overdueSince: string | null;
  /** Days past due as reported, used when overdueSince is absent. */
  dpd: number;
  securityValue: number;
  bankClassification: IracAssetClass;
  bankProvision: number;
}

export interface IracClassification {
  dpd: number;
  /** First day the account is NPA (null when Standard). */
  npaDate: string | null;
  classification: IracAssetClass;
}

/** Effective days past due as on `asOn`. Never negative. */
export function effectiveDpd(
  loan: Pick<IracLoanInput, "overdueSince" | "dpd">,
  asOn: string,
): number {
  if (loan.overdueSince) {
    return Math.max(0, daysBetween(loan.overdueSince, asOn));
  }
  return Math.max(0, Math.trunc(loan.dpd));
}

/**
 * Asset class under the parameters.
 *
 * NPA when DPD > npaOverdueDays[facility]; the NPA date is the first day past
 * the threshold (overdue since + threshold + 1). Age buckets are calendar
 * months from the NPA date, inclusive at the upper bound: an account exactly
 * 12 months into NPA is still Sub-standard.
 */
export function classifyLoan(
  loan: Pick<
    IracLoanInput,
    "overdueSince" | "dpd" | "facilityType" | "outstanding" | "securityValue"
  >,
  params: IracParameters,
  asOn: string,
): IracClassification {
  const dpd = effectiveDpd(loan, asOn);
  const threshold = params.npaOverdueDays[loan.facilityType];
  if (dpd <= threshold) {
    return { dpd, npaDate: null, classification: "STANDARD" };
  }

  const npaDate = addDays(asOn, threshold + 1 - dpd);

  // Erosion of security: positive realisable value under the floor → Loss.
  // A zero security value means unsecured, not eroded, so it is aged instead.
  const outstandingPaise = toPaise(loan.outstanding);
  const securityPaise = toPaise(loan.securityValue);
  if (
    params.lossSecurityErosionPct > 0 &&
    securityPaise > 0 &&
    outstandingPaise > 0 &&
    securityPaise < pctOfPaise(outstandingPaise, params.lossSecurityErosionPct)
  ) {
    return { dpd, npaDate, classification: "LOSS" };
  }

  const subEnd = addMonths(npaDate, params.substandardMaxMonths);
  if (asOn <= subEnd) return { dpd, npaDate, classification: "SUB_STANDARD" };

  const d1End = addMonths(
    npaDate,
    params.substandardMaxMonths + params.doubtfulD1MaxMonths,
  );
  if (asOn <= d1End) return { dpd, npaDate, classification: "DOUBTFUL_1" };

  const d2End = addMonths(
    npaDate,
    params.substandardMaxMonths + params.doubtfulD2MaxMonths,
  );
  if (asOn <= d2End) return { dpd, npaDate, classification: "DOUBTFUL_2" };

  return { dpd, npaDate, classification: "DOUBTFUL_3" };
}

// ─── Provisioning ───────────────────────────────────────────────────────────

export interface IracProvision {
  securedPortion: number;
  unsecuredPortion: number;
  required: number;
}

export function requiredProvision(
  cls: IracAssetClass,
  loan: Pick<IracLoanInput, "outstanding" | "securityValue" | "sector">,
  params: IracParameters,
): IracProvision {
  const outstanding = Math.max(0, toPaise(loan.outstanding));
  const secured = Math.min(
    Math.max(0, toPaise(loan.securityValue)),
    outstanding,
  );
  const unsecured = outstanding - secured;
  const p = params.provisionPct;

  let required: number;
  const portions = (r: PortionRates) =>
    pctOfPaise(secured, r.securedPct) + pctOfPaise(unsecured, r.unsecuredPct);
  switch (cls) {
    case "STANDARD":
      required = pctOfPaise(outstanding, p.standard[loan.sector]);
      break;
    case "SUB_STANDARD":
      required = portions(p.subStandard);
      break;
    case "DOUBTFUL_1":
      required = portions(p.doubtful1);
      break;
    case "DOUBTFUL_2":
      required = portions(p.doubtful2);
      break;
    case "DOUBTFUL_3":
      required = portions(p.doubtful3);
      break;
    case "LOSS":
      required = pctOfPaise(outstanding, p.loss);
      break;
  }

  return {
    securedPortion: fromPaise(secured),
    unsecuredPortion: fromPaise(unsecured),
    required: fromPaise(required),
  };
}

// ─── Deviations ─────────────────────────────────────────────────────────────

export interface IracExceptionDraft {
  type: Exclude<IracDeviationType, "OVER_CLASSIFICATION">;
  severity: IracSeverity;
  /** Provision shortfall in rupees (0 for a classification-only exception). */
  amount: number;
  detail: string;
}

export interface IracPositionResult {
  recordId: string;
  branchId: string;
  accountNo: string;
  dpd: number;
  npaDate: string | null;
  computedClassification: IracAssetClass;
  computedProvision: number;
  securedPortion: number;
  unsecuredPortion: number;
  bankClassification: IracAssetClass;
  bankProvision: number;
  /** max(0, computed − bank), rupees. */
  provisionShortfall: number;
  deviations: IracDeviationType[];
  exceptions: IracExceptionDraft[];
}

function classificationDetail(
  loan: IracLoanInput,
  c: IracClassification,
): string {
  const since = c.npaDate ? `, NPA from ${formatIsoDate(c.npaDate)}` : "";
  return (
    `Bank classifies ${IRAC_CLASS_LABEL[loan.bankClassification]}; ` +
    `IRAC norms give ${IRAC_CLASS_LABEL[c.classification]} (DPD ${c.dpd}${since}).`
  );
}

function rupees(n: number): string {
  return n.toFixed(2);
}

/** Recompute one account and compare with the bank's position. */
export function evaluateLoan(
  loan: IracLoanInput,
  params: IracParameters,
  asOn: string,
): IracPositionResult {
  const c = classifyLoan(loan, params, asOn);
  const prov = requiredProvision(c.classification, loan, params);
  const bankProvisionPaise = toPaise(loan.bankProvision);
  const shortfallPaise = Math.max(
    0,
    toPaise(prov.required) - bankProvisionPaise,
  );
  const shortfall = fromPaise(shortfallPaise);

  const deviations: IracDeviationType[] = [];
  const exceptions: IracExceptionDraft[] = [];

  const computedRank = CLASS_RANK[c.classification];
  const bankRank = CLASS_RANK[loan.bankClassification];

  if (isNpa(c.classification) && loan.bankClassification === "STANDARD") {
    deviations.push("DELAYED_NPA_RECOGNITION");
    exceptions.push({
      type: "DELAYED_NPA_RECOGNITION",
      severity: "HIGH",
      amount: 0,
      detail: classificationDetail(loan, c),
    });
  } else if (computedRank > bankRank) {
    deviations.push("UNDER_CLASSIFICATION");
    exceptions.push({
      type: "UNDER_CLASSIFICATION",
      severity: computedRank - bankRank >= 2 ? "HIGH" : "MEDIUM",
      amount: 0,
      detail: classificationDetail(loan, c),
    });
  } else if (computedRank < bankRank) {
    // The bank is more conservative than the norms: recorded on the
    // position for the reviewer, not raised as an exception.
    deviations.push("OVER_CLASSIFICATION");
  }

  if (shortfallPaise > toPaise(params.provisionToleranceRupees)) {
    deviations.push("PROVISION_SHORTFALL");
    exceptions.push({
      type: "PROVISION_SHORTFALL",
      severity:
        shortfall >= params.highSeverityShortfallRupees ? "HIGH" : "MEDIUM",
      amount: shortfall,
      detail:
        `Provision held ₹${rupees(loan.bankProvision)}; required ` +
        `₹${rupees(prov.required)} as ${IRAC_CLASS_LABEL[c.classification]}; ` +
        `shortfall ₹${rupees(shortfall)}.`,
    });
  }

  return {
    recordId: loan.recordId,
    branchId: loan.branchId,
    accountNo: loan.accountNo,
    dpd: c.dpd,
    npaDate: c.npaDate,
    computedClassification: c.classification,
    computedProvision: prov.required,
    securedPortion: prov.securedPortion,
    unsecuredPortion: prov.unsecuredPortion,
    bankClassification: loan.bankClassification,
    bankProvision: loan.bankProvision,
    provisionShortfall: shortfall,
    deviations,
    exceptions,
  };
}

// ─── Run ────────────────────────────────────────────────────────────────────

export interface IracBranchSummary {
  branchId: string;
  accounts: number;
  outstanding: number;
  computedNpaAccounts: number;
  bankNpaAccounts: number;
  classificationMismatches: number;
  provisionShortfall: number;
  exceptions: number;
}

export interface IracRunSummary {
  accounts: number;
  outstanding: number;
  bankProvision: number;
  requiredProvision: number;
  /** Sum of per-account shortfalls (excess provision on one account never offsets another). */
  provisionShortfall: number;
  computedNpaAccounts: number;
  computedNpaOutstanding: number;
  bankNpaAccounts: number;
  bankNpaOutstanding: number;
  byClass: Record<
    IracAssetClass,
    {
      computedAccounts: number;
      bankAccounts: number;
      computedOutstanding: number;
    }
  >;
  byDeviation: Record<IracDeviationType, number>;
  exceptions: number;
  byBranch: IracBranchSummary[];
}

export interface IracRunResult {
  positions: IracPositionResult[];
  summary: IracRunSummary;
}

function emptyByClass(): IracRunSummary["byClass"] {
  return Object.fromEntries(
    IRAC_CLASSES.map((c) => [
      c,
      { computedAccounts: 0, bankAccounts: 0, computedOutstanding: 0 },
    ]),
  ) as IracRunSummary["byClass"];
}

export function summariseRun(
  positions: IracPositionResult[],
  outstandingById: Map<string, number>,
): IracRunSummary {
  const byClassPaise = emptyByClass();
  const byDeviation = Object.fromEntries(
    IRAC_DEVIATION_TYPES.map((d) => [d, 0]),
  ) as Record<IracDeviationType, number>;
  const branches = new Map<
    string,
    Omit<IracBranchSummary, "outstanding" | "provisionShortfall"> & {
      outstandingPaise: number;
      shortfallPaise: number;
    }
  >();

  let outstanding = 0;
  let bankProvision = 0;
  let required = 0;
  let shortfall = 0;
  let computedNpa = 0;
  let computedNpaOs = 0;
  let bankNpa = 0;
  let bankNpaOs = 0;
  let exceptions = 0;

  for (const p of positions) {
    const os = toPaise(outstandingById.get(p.recordId) ?? 0);
    outstanding += os;
    bankProvision += toPaise(p.bankProvision);
    required += toPaise(p.computedProvision);
    shortfall += toPaise(p.provisionShortfall);
    exceptions += p.exceptions.length;

    byClassPaise[p.computedClassification].computedAccounts++;
    byClassPaise[p.computedClassification].computedOutstanding += os;
    byClassPaise[p.bankClassification].bankAccounts++;
    if (isNpa(p.computedClassification)) {
      computedNpa++;
      computedNpaOs += os;
    }
    if (isNpa(p.bankClassification)) {
      bankNpa++;
      bankNpaOs += os;
    }
    for (const d of p.deviations) byDeviation[d]++;

    const b = branches.get(p.branchId) ?? {
      branchId: p.branchId,
      accounts: 0,
      outstandingPaise: 0,
      computedNpaAccounts: 0,
      bankNpaAccounts: 0,
      classificationMismatches: 0,
      shortfallPaise: 0,
      exceptions: 0,
    };
    b.accounts++;
    b.outstandingPaise += os;
    if (isNpa(p.computedClassification)) b.computedNpaAccounts++;
    if (isNpa(p.bankClassification)) b.bankNpaAccounts++;
    if (p.computedClassification !== p.bankClassification)
      b.classificationMismatches++;
    b.shortfallPaise += toPaise(p.provisionShortfall);
    b.exceptions += p.exceptions.length;
    branches.set(p.branchId, b);
  }

  const byClass = emptyByClass();
  for (const c of IRAC_CLASSES) {
    byClass[c] = {
      ...byClassPaise[c],
      computedOutstanding: fromPaise(byClassPaise[c].computedOutstanding),
    };
  }

  const byBranch: IracBranchSummary[] = [...branches.values()]
    .map(({ outstandingPaise, shortfallPaise, ...rest }) => ({
      ...rest,
      outstanding: fromPaise(outstandingPaise),
      provisionShortfall: fromPaise(shortfallPaise),
    }))
    .sort(
      (a, b) =>
        b.exceptions - a.exceptions ||
        b.provisionShortfall - a.provisionShortfall ||
        a.branchId.localeCompare(b.branchId),
    );

  return {
    accounts: positions.length,
    outstanding: fromPaise(outstanding),
    bankProvision: fromPaise(bankProvision),
    requiredProvision: fromPaise(required),
    provisionShortfall: fromPaise(shortfall),
    computedNpaAccounts: computedNpa,
    computedNpaOutstanding: fromPaise(computedNpaOs),
    bankNpaAccounts: bankNpa,
    bankNpaOutstanding: fromPaise(bankNpaOs),
    byClass,
    byDeviation,
    exceptions,
    byBranch,
  };
}

/** Recompute every account of an import. Order of positions follows accountNo. */
export function runIrac(
  loans: IracLoanInput[],
  params: IracParameters,
  asOn: string,
): IracRunResult {
  toUtcMs(asOn); // reject a malformed as-on date up front
  const sorted = [...loans].sort((a, b) =>
    a.accountNo < b.accountNo ? -1 : a.accountNo > b.accountNo ? 1 : 0,
  );
  const positions = sorted.map((l) => evaluateLoan(l, params, asOn));
  const outstandingById = new Map(
    sorted.map((l) => [l.recordId, l.outstanding]),
  );
  return { positions, summary: summariseRun(positions, outstandingById) };
}

// ─── Canonical forms for the immutable run log ──────────────────────────────

/**
 * Deterministic serialisation of the engine input. The run action hashes it
 * (sha256) so an examiner can prove which data a run saw. Record ids are
 * excluded: the hash is of the loan data, not of database keys.
 */
export function canonicalEngineInput(
  loans: IracLoanInput[],
  asOn: string,
): string {
  const rows = [...loans]
    .sort((a, b) =>
      a.accountNo < b.accountNo ? -1 : a.accountNo > b.accountNo ? 1 : 0,
    )
    .map((l) => [
      l.accountNo,
      l.branchId,
      l.facilityType,
      l.sector,
      toPaise(l.outstanding),
      l.overdueSince,
      l.dpd,
      toPaise(l.securityValue),
      l.bankClassification,
      toPaise(l.bankProvision),
    ]);
  return JSON.stringify({ asOn, rows });
}

/** Deterministic serialisation of the per-account output, for outputsHash. */
export function canonicalEngineOutput(positions: IracPositionResult[]): string {
  return JSON.stringify(
    positions.map((p) => [
      p.accountNo,
      p.computedClassification,
      p.npaDate,
      p.dpd,
      toPaise(p.computedProvision),
      toPaise(p.provisionShortfall),
      p.deviations,
    ]),
  );
}
