/**
 * M11 predictive branch-risk score. Pure logistic scoring over historical
 * features with coefficients from src/lib/branch-risk-model.ts (which also
 * documents how to recalibrate). No Prisma, no clock.
 */
import {
  BRANCH_RISK_MODEL,
  RATING_RISK,
  type BranchRiskFeatureKey,
  type BranchRiskModel,
} from "./branch-risk-model";

export interface BranchRiskFeatures {
  branchId: string;
  branchName: string;
  /** Latest rating band, e.g. "SATISFACTORY"; null when never rated. */
  priorRating: string | null;
  repeatFindings: number | null;
  overdueCompliance: number | null;
  /** Latest RAM composite on the 0–5 scale; null when not assessed. */
  ramComposite: number | null;
}

export interface RiskContribution {
  feature: BranchRiskFeatureKey;
  label: string;
  /** Raw input as shown to the user. */
  rawValue: string;
  /** Transformed value fed to the model. */
  value: number;
  /** coefficient × value — the feature's push on the log-odds. */
  contribution: number;
  imputed: boolean;
}

export interface BranchRiskPrediction {
  branchId: string;
  branchName: string;
  probability: number;
  logOdds: number;
  band: "High" | "Elevated" | "Low";
  contributions: RiskContribution[];
  explanation: string;
  modelVersion: string;
}

export function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

/** Map a raw feature to the model's scale; null → not known. */
export function transformFeature(
  key: BranchRiskFeatureKey,
  f: BranchRiskFeatures,
): number | null {
  switch (key) {
    case "priorRating":
      return f.priorRating !== null && f.priorRating in RATING_RISK
        ? RATING_RISK[f.priorRating]
        : null;
    case "repeatFindings":
      return f.repeatFindings === null
        ? null
        : Math.log1p(Math.max(0, f.repeatFindings));
    case "overdueCompliance":
      return f.overdueCompliance === null
        ? null
        : Math.log1p(Math.max(0, f.overdueCompliance));
    case "ramComposite":
      return f.ramComposite === null
        ? null
        : Math.min(5, Math.max(0, f.ramComposite)) / 5;
  }
}

function rawValue(key: BranchRiskFeatureKey, f: BranchRiskFeatures): string {
  switch (key) {
    case "priorRating":
      return f.priorRating
        ? f.priorRating.replace(/_/g, " ").toLowerCase()
        : "not rated";
    case "repeatFindings":
      return f.repeatFindings === null ? "unknown" : String(f.repeatFindings);
    case "overdueCompliance":
      return f.overdueCompliance === null
        ? "unknown"
        : String(f.overdueCompliance);
    case "ramComposite":
      return f.ramComposite === null
        ? "not assessed"
        : f.ramComposite.toFixed(2);
  }
}

const FEATURE_ORDER: BranchRiskFeatureKey[] = [
  "priorRating",
  "repeatFindings",
  "overdueCompliance",
  "ramComposite",
];

export function predictBranchRisk(
  f: BranchRiskFeatures,
  model: BranchRiskModel = BRANCH_RISK_MODEL,
): BranchRiskPrediction {
  const contributions: RiskContribution[] = FEATURE_ORDER.map((key) => {
    const t = transformFeature(key, f);
    const value = t ?? model.imputed[key];
    return {
      feature: key,
      label: model.labels[key],
      rawValue: rawValue(key, f),
      value,
      contribution: model.coefficients[key] * value,
      imputed: t === null,
    };
  });
  const logOdds =
    model.intercept + contributions.reduce((s, c) => s + c.contribution, 0);
  const probability = sigmoid(logOdds);
  const band =
    model.bands.find((b) => probability >= b.min)?.label ??
    model.bands[model.bands.length - 1].label;

  const ranked = [...contributions].sort(
    (a, b) =>
      b.contribution - a.contribution ||
      FEATURE_ORDER.indexOf(a.feature) - FEATURE_ORDER.indexOf(b.feature),
  );
  const top = ranked
    .filter((c) => c.contribution > 0)
    .slice(0, 2)
    .map(
      (c) =>
        `${c.label.toLowerCase()} ${c.rawValue}${c.imputed ? " (assumed)" : ""}`,
    );
  const explanation =
    `${Math.round(probability * 100)}% likelihood of a Moderate or Poor outcome at the next audit.` +
    (top.length > 0 ? ` Main drivers: ${top.join("; ")}.` : "");

  return {
    branchId: f.branchId,
    branchName: f.branchName,
    probability,
    logOdds,
    band,
    contributions: ranked,
    explanation,
    modelVersion: model.version,
  };
}

/** Score every branch and rank by probability (then name) descending. */
export function rankBranchRisk(
  rows: readonly BranchRiskFeatures[],
  model: BranchRiskModel = BRANCH_RISK_MODEL,
): BranchRiskPrediction[] {
  return rows
    .map((r) => predictBranchRisk(r, model))
    .sort(
      (a, b) =>
        b.probability - a.probability ||
        a.branchName.localeCompare(b.branchName) ||
        (a.branchId < b.branchId ? -1 : 1),
    );
}
