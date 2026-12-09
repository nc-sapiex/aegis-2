/**
 * M18 EDP / IS audit — risk arithmetic (SDD p.63).
 *
 * Pure: takes values, returns values. No Prisma, no clock — callers pass
 * `asOf`. Three calculations live here:
 *
 *  - scoreApplication: inherent + control-gap risk of one application in the
 *    inventory, 0–100, with the factors that produced it.
 *  - scoreVendor: outsourcing risk of one vendor arrangement, 0–100 and a
 *    HIGH / MEDIUM / LOW rating.
 *  - evaluateDrill: whether a DR drill met its RTO and RPO targets.
 */

export const APPLICATION_TYPES = [
  "CBS",
  "INTERNET_BANKING",
  "MOBILE_BANKING",
  "UPI",
  "ATM_SWITCH",
  "CARD_HOST",
  "LOS_LMS",
  "EMAIL",
  "OTHER",
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const APPLICATION_TYPE_LABELS: Record<ApplicationType, string> = {
  CBS: "Core banking (CBS)",
  INTERNET_BANKING: "Internet banking",
  MOBILE_BANKING: "Mobile banking",
  UPI: "UPI",
  ATM_SWITCH: "ATM switch",
  CARD_HOST: "Card host",
  LOS_LMS: "Loan origination / management",
  EMAIL: "Email",
  OTHER: "Other",
};

export const CRITICALITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const DATA_CLASSIFICATIONS = [
  "RESTRICTED",
  "CONFIDENTIAL",
  "INTERNAL",
  "PUBLIC",
] as const;
export type DataClassification = (typeof DATA_CLASSIFICATIONS)[number];

export const HOSTING_TYPES = [
  "ON_PREMISE",
  "CLOUD",
  "MANAGED_SERVICE",
  "HYBRID",
] as const;
export type HostingType = (typeof HOSTING_TYPES)[number];

export const HOSTING_LABELS: Record<HostingType, string> = {
  ON_PREMISE: "On premise",
  CLOUD: "Cloud",
  MANAGED_SERVICE: "Managed service",
  HYBRID: "Hybrid",
};

export type RiskBand = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface RiskFactor {
  label: string;
  points: number;
}

export interface ApplicationRiskInput {
  criticality: string;
  dataClassification: string | null;
  hostingType: string;
  internetFacing: boolean;
  /** A third-party vendor supplies or runs the application. */
  hasVendor: boolean;
  visitorialRights: boolean;
  lastIsAuditDate: Date | null;
  lastDrTestDate: Date | null;
  /** Open IS checklist exceptions (non-compliant or partial) on this app. */
  openExceptions: number;
  asOf: Date;
}

export interface ApplicationRiskResult {
  score: number;
  band: RiskBand;
  factors: RiskFactor[];
}

const CRITICALITY_POINTS: Record<string, number> = {
  CRITICAL: 40,
  HIGH: 30,
  MEDIUM: 18,
  LOW: 8,
};

const CLASSIFICATION_POINTS: Record<string, number> = {
  RESTRICTED: 15,
  CONFIDENTIAL: 10,
  INTERNAL: 5,
  PUBLIC: 0,
};

const HOSTING_POINTS: Record<string, number> = {
  ON_PREMISE: 0,
  HYBRID: 3,
  CLOUD: 5,
  MANAGED_SERVICE: 5,
};

/** Months between IS audits expected for each criticality. */
export const IS_AUDIT_INTERVAL_MONTHS: Record<Criticality, number> = {
  CRITICAL: 12,
  HIGH: 12,
  MEDIUM: 24,
  LOW: 36,
};

/** Whole months from `from` to `to` (floor; negative when `to` is earlier). */
export function monthsBetween(from: Date, to: Date): number {
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return months;
}

export function bandForScore(score: number): RiskBand {
  if (score >= 75) return "CRITICAL";
  if (score >= 55) return "HIGH";
  if (score >= 35) return "MEDIUM";
  return "LOW";
}

export function scoreApplication(
  input: ApplicationRiskInput,
): ApplicationRiskResult {
  const factors: RiskFactor[] = [];
  const add = (label: string, points: number) => {
    if (points > 0) factors.push({ label, points });
  };

  add(
    `Criticality ${input.criticality.toLowerCase()}`,
    CRITICALITY_POINTS[input.criticality] ?? CRITICALITY_POINTS.MEDIUM,
  );

  if (input.dataClassification === null) {
    add("Data classification not recorded", 10);
  } else {
    add(
      `${input.dataClassification.toLowerCase()} data`,
      CLASSIFICATION_POINTS[input.dataClassification] ?? 10,
    );
  }

  if (input.internetFacing) add("Internet facing", 10);
  add("Hosted off premise", HOSTING_POINTS[input.hostingType] ?? 0);
  if (input.hasVendor && !input.visitorialRights) {
    add("No RBI visitorial-rights clause", 5);
  }

  if (!input.lastIsAuditDate) {
    add("Never IS audited", 10);
  } else {
    const interval =
      IS_AUDIT_INTERVAL_MONTHS[input.criticality as Criticality] ?? 24;
    const age = monthsBetween(input.lastIsAuditDate, input.asOf);
    if (age > interval) add("IS audit overdue", 10);
    else if (age > interval / 2) add("IS audit due within the cycle", 3);
  }

  const needsDr =
    input.criticality === "CRITICAL" || input.criticality === "HIGH";
  if (!input.lastDrTestDate) {
    add("DR never tested", needsDr ? 10 : 4);
  } else {
    const age = monthsBetween(input.lastDrTestDate, input.asOf);
    if (age > 12) add("DR test older than 12 months", needsDr ? 8 : 3);
    else if (age > 6 && needsDr) add("DR test older than 6 months", 4);
  }

  if (input.openExceptions > 0) {
    add(
      `${input.openExceptions} open IS exception${input.openExceptions === 1 ? "" : "s"}`,
      Math.min(10, input.openExceptions * 2),
    );
  }

  const score = Math.min(
    100,
    factors.reduce((sum, f) => sum + f.points, 0),
  );
  return { score, band: bandForScore(score), factors };
}

/** Date the next IS audit falls due, from the last one and criticality. */
export function nextIsAuditDue(
  criticality: string,
  lastIsAuditDate: Date | null,
): Date | null {
  if (!lastIsAuditDate) return null;
  const months =
    IS_AUDIT_INTERVAL_MONTHS[criticality as Criticality] ??
    IS_AUDIT_INTERVAL_MONTHS.MEDIUM;
  const due = new Date(lastIsAuditDate.getTime());
  due.setUTCMonth(due.getUTCMonth() + months);
  return due;
}

// ─── Vendor risk ────────────────────────────────────────────────────────────

export type VendorRating = "HIGH" | "MEDIUM" | "LOW";

export interface VendorRiskInput {
  /** Criticality of the application the vendor supports, if linked. */
  applicationCriticality: string | null;
  /** SLA compliance in percent (0–100), null when not measured. */
  slaCompliance: number | null;
  contractEnd: Date | null;
  rightToAudit: boolean | null;
  dataLocalised: boolean | null;
  exitPlan: boolean | null;
  bcpTested: boolean | null;
  securityCertified: boolean | null;
  subcontracting: boolean | null;
  asOf: Date;
}

export interface VendorRiskResult {
  score: number;
  rating: VendorRating;
  factors: RiskFactor[];
}

const VENDOR_CRITICALITY_POINTS: Record<string, number> = {
  CRITICAL: 10,
  HIGH: 6,
  MEDIUM: 3,
  LOW: 0,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function scoreVendor(input: VendorRiskInput): VendorRiskResult {
  const factors: RiskFactor[] = [];
  const add = (label: string, points: number) => {
    if (points > 0) factors.push({ label, points });
  };

  // A control the bank should have: absent scores full, unknown half.
  const control = (
    value: boolean | null,
    absentLabel: string,
    points: number,
  ) => {
    if (value === false) add(absentLabel, points);
    else if (value === null) add(`${absentLabel} (not confirmed)`, points / 2);
  };

  control(input.rightToAudit, "No right-to-audit clause", 15);
  control(input.dataLocalised, "Data not stored in India", 15);
  control(input.exitPlan, "No exit plan", 10);
  control(input.bcpTested, "Vendor BCP not tested", 10);
  control(input.securityCertified, "No security certification", 10);
  if (input.subcontracting === true) add("Subcontracts the service", 10);
  else if (input.subcontracting === null)
    add("Subcontracting not confirmed", 5);

  if (input.slaCompliance === null) add("SLA compliance not measured", 5);
  else if (input.slaCompliance < 95) add("SLA compliance below 95%", 15);
  else if (input.slaCompliance < 99) add("SLA compliance below 99%", 8);

  if (input.contractEnd) {
    const daysLeft = Math.floor(
      (input.contractEnd.getTime() - input.asOf.getTime()) / DAY_MS,
    );
    if (daysLeft < 0) add("Contract expired", 10);
    else if (daysLeft <= 90) add("Contract ends within 90 days", 5);
  }

  if (input.applicationCriticality) {
    add(
      `Supports a ${input.applicationCriticality.toLowerCase()} application`,
      VENDOR_CRITICALITY_POINTS[input.applicationCriticality] ?? 0,
    );
  }

  const score = Math.min(
    100,
    Math.round(factors.reduce((sum, f) => sum + f.points, 0)),
  );
  const rating: VendorRating =
    score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW";
  return { score, rating, factors };
}

// ─── DR drill ───────────────────────────────────────────────────────────────

export type DrillOutcome = "MET" | "PARTIALLY_MET" | "NOT_MET";

export interface DrillInput {
  rtoTargetMinutes: number;
  rpoTargetMinutes: number;
  rtoAchievedMinutes: number | null;
  rpoAchievedMinutes: number | null;
}

export interface DrillEvaluation {
  outcome: DrillOutcome | null;
  rtoMet: boolean | null;
  rpoMet: boolean | null;
}

export function evaluateDrill(input: DrillInput): DrillEvaluation {
  const rtoMet =
    input.rtoAchievedMinutes === null
      ? null
      : input.rtoAchievedMinutes <= input.rtoTargetMinutes;
  const rpoMet =
    input.rpoAchievedMinutes === null
      ? null
      : input.rpoAchievedMinutes <= input.rpoTargetMinutes;
  if (rtoMet === null || rpoMet === null) {
    return { outcome: null, rtoMet, rpoMet };
  }
  const outcome: DrillOutcome =
    rtoMet && rpoMet ? "MET" : rtoMet || rpoMet ? "PARTIALLY_MET" : "NOT_MET";
  return { outcome, rtoMet, rpoMet };
}

/** A planned drill whose planned date has passed without being conducted. */
export function isDrillOverdue(
  drill: { status: string; plannedDate: Date },
  asOf: Date,
): boolean {
  return (
    drill.status === "PLANNED" && drill.plannedDate.getTime() < asOf.getTime()
  );
}
