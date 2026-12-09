/**
 * Reference values for the Regulatory Observation & Follow-up Hub (SDD M19).
 *
 * Pure constants and label helpers, shared by the engines, server actions,
 * pages and exports. The database stores the codes as plain strings.
 */

export const REGULATORY_SOURCES = [
  "RBI_INSPECTION",
  "STATUTORY_AUDIT",
  "CONCURRENT_AUDIT",
  "INTERNAL_AUDIT",
  "NABARD_INSPECTION",
  "OTHER",
] as const;

export type RegulatorySource = (typeof REGULATORY_SOURCES)[number];

const SOURCE_LABELS: Record<RegulatorySource, string> = {
  RBI_INSPECTION: "RBI inspection",
  STATUTORY_AUDIT: "Statutory audit",
  CONCURRENT_AUDIT: "Concurrent audit",
  INTERNAL_AUDIT: "Internal audit",
  NABARD_INSPECTION: "NABARD inspection",
  OTHER: "Other",
};

/** Who the ATR goes to, for the "Submitted to …" wording. */
const SOURCE_AUTHORITY: Record<RegulatorySource, string> = {
  RBI_INSPECTION: "RBI",
  STATUTORY_AUDIT: "statutory auditor",
  CONCURRENT_AUDIT: "concurrent auditor",
  INTERNAL_AUDIT: "Audit Committee",
  NABARD_INSPECTION: "NABARD",
  OTHER: "authority",
};

export function isRegulatorySource(value: string): value is RegulatorySource {
  return (REGULATORY_SOURCES as readonly string[]).includes(value);
}

export function sourceLabel(source: string): string {
  return isRegulatorySource(source) ? SOURCE_LABELS[source] : source;
}

export function authorityLabel(source: string): string {
  return isRegulatorySource(source) ? SOURCE_AUTHORITY[source] : "authority";
}

export const REGULATORY_SEVERITIES = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
] as const;

export type RegulatorySeverity = (typeof REGULATORY_SEVERITIES)[number];

/**
 * SDD wording (critical / major / minor / procedural) mapped onto the
 * platform's four severities, so a pasted RBI report can keep its own words.
 */
export const SEVERITY_ALIASES: Record<string, RegulatorySeverity> = {
  CRITICAL: "CRITICAL",
  HIGH: "HIGH",
  MAJOR: "HIGH",
  MEDIUM: "MEDIUM",
  MINOR: "MEDIUM",
  LOW: "LOW",
  PROCEDURAL: "LOW",
};

export const REGULATORY_RISK_CATEGORIES = [
  "GOVERNANCE",
  "CREDIT",
  "OPERATIONAL",
  "COMPLIANCE",
  "KYC_AML",
  "LIQUIDITY",
  "MARKET",
  "IT_CYBER",
  "CAPITAL",
  "EARNINGS",
] as const;

export type RegulatoryRiskCategory =
  (typeof REGULATORY_RISK_CATEGORIES)[number];

const RISK_CATEGORY_LABELS: Record<RegulatoryRiskCategory, string> = {
  GOVERNANCE: "Governance",
  CREDIT: "Credit",
  OPERATIONAL: "Operational",
  COMPLIANCE: "Compliance",
  KYC_AML: "KYC / AML",
  LIQUIDITY: "Liquidity",
  MARKET: "Market",
  IT_CYBER: "IT and cyber",
  CAPITAL: "Capital",
  EARNINGS: "Earnings",
};

export function riskCategoryLabel(code: string | null | undefined): string {
  if (!code) return "";
  return (RISK_CATEGORY_LABELS as Record<string, string>)[code] ?? code;
}

/** Resolve a typed category (code or label, any case) to its code. */
export function normalizeRiskCategory(
  value: string,
): RegulatoryRiskCategory | null {
  const key = value
    .trim()
    .toUpperCase()
    .replace(/[\s/&-]+/g, "_");
  if ((REGULATORY_RISK_CATEGORIES as readonly string[]).includes(key)) {
    return key as RegulatoryRiskCategory;
  }
  const byLabel = REGULATORY_RISK_CATEGORIES.find(
    (c) => RISK_CATEGORY_LABELS[c].toLowerCase() === value.trim().toLowerCase(),
  );
  if (byLabel) return byLabel;
  if (key === "IT" || key === "CYBER") return "IT_CYBER";
  if (key === "KYC" || key === "AML") return "KYC_AML";
  return null;
}

export const REGULATORY_DEPARTMENTS = [
  "CREDIT",
  "OPERATIONS",
  "ACCOUNTS",
  "TREASURY",
  "IT",
  "HR",
  "LEGAL_RECOVERY",
  "COMPLIANCE",
  "RISK",
  "AUDIT",
  "BOARD_SECRETARIAT",
] as const;

export type RegulatoryDepartment = (typeof REGULATORY_DEPARTMENTS)[number];

const DEPARTMENT_LABELS: Record<RegulatoryDepartment, string> = {
  CREDIT: "Credit",
  OPERATIONS: "Operations",
  ACCOUNTS: "Accounts",
  TREASURY: "Treasury",
  IT: "IT",
  HR: "HR",
  LEGAL_RECOVERY: "Legal and recovery",
  COMPLIANCE: "Compliance",
  RISK: "Risk management",
  AUDIT: "Internal audit",
  BOARD_SECRETARIAT: "Board secretariat",
};

export function departmentLabel(code: string | null | undefined): string {
  if (!code) return "";
  return (DEPARTMENT_LABELS as Record<string, string>)[code] ?? code;
}

export const PARA_ACTION_STATUSES = ["OPEN", "IN_PROGRESS", "DONE"] as const;

export type ParaActionStatus = (typeof PARA_ACTION_STATUSES)[number];

const PARA_ACTION_STATUS_LABELS: Record<ParaActionStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  DONE: "Done",
};

export function paraActionStatusLabel(status: string): string {
  return (
    (PARA_ACTION_STATUS_LABELS as Record<string, string>)[status] ?? status
  );
}
