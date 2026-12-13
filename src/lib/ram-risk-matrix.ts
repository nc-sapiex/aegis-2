/**
 * RAM risk matrix — business risk × control risk, with a trend for each.
 *
 * Pure: no Prisma, no clock. Implements paras 28-29 of RBI's Urban
 * Co-operative Banks - Internal Audit Function Directions, 2026. The cells are
 * RBI's illustrative matrix for commercial banks; the UCB Directions require a
 * matrix without prescribing one.
 *
 * Spec: docs/superpowers/specs/2026-12-13-ram-risk-matrix-design.md
 */
import {
  computeCompositeScore,
  DEFAULT_RAM_THRESHOLDS,
  deriveRiskCategory,
  type RamScoreInput,
} from "./ram-engine";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";
export type RiskTrend = "INCREASING" | "STABLE" | "DECREASING";

/** Lowest to highest. */
export const RISK_RATINGS = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "VERY_HIGH",
  "EXTREMELY_HIGH",
] as const;
export type RiskRating = (typeof RISK_RATINGS)[number];

/** RISK_MATRIX[business][control] */
export const RISK_MATRIX: Record<RiskLevel, Record<RiskLevel, RiskRating>> = {
  HIGH: { LOW: "HIGH", MEDIUM: "VERY_HIGH", HIGH: "EXTREMELY_HIGH" },
  MEDIUM: { LOW: "MEDIUM", MEDIUM: "HIGH", HIGH: "VERY_HIGH" },
  LOW: { LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH" },
};

const RISK_RATING_LABELS: Record<RiskRating, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  VERY_HIGH: "Very High",
  EXTREMELY_HIGH: "Extremely High",
};

export const RISK_TREND_LABELS: Record<RiskTrend, string> = {
  INCREASING: "Increasing",
  STABLE: "Stable",
  DECREASING: "Decreasing",
};

/** A change this large on the 1-5 scale counts as a trend. */
export const TREND_THRESHOLD = 0.25;

/** Repeat findings point at weak controls, so they lift the control score. */
export const REPEAT_UPLIFT_FACTOR = 1.5;
const MAX_SCORE = 5;

export interface RamGroupScoreInput extends RamScoreInput {
  category: string; // "BUSINESS_RISK" or "CONTROL_RISK"
}

export interface PreviousAssessment {
  assessmentYear: string;
  businessRiskScore: number;
  controlRiskScore: number;
}

export interface RamMatrixResult {
  businessRiskScore: number;
  controlRiskScore: number; // After repeat uplift
  rawControlRiskScore: number; // Before repeat uplift
  businessRiskLevel: RiskLevel;
  controlRiskLevel: RiskLevel;
  businessRiskTrend: RiskTrend | null;
  controlRiskTrend: RiskTrend | null;
  trendComparedToYear: string | null;
  rating: RiskRating;
  auditFrequency: number; // Months
  compositeScore: number; // Weighted average, for reference only
  rawCompositeScore: number;
  repeatUpliftApplied: boolean;
  repeatFindingCount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function isRiskRating(value: unknown): value is RiskRating {
  return (RISK_RATINGS as readonly unknown[]).includes(value);
}

/** "VERY_HIGH" → "Very High"; a dash for nothing recorded. */
export function riskRatingLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return isRiskRating(value) ? RISK_RATING_LABELS[value] : value;
}

function splitGroups(scores: RamGroupScoreInput[]) {
  const business = scores.filter((s) => s.category === "BUSINESS_RISK");
  const control = scores.filter((s) => s.category === "CONTROL_RISK");

  const stray = scores.find(
    (s) => s.category !== "BUSINESS_RISK" && s.category !== "CONTROL_RISK",
  );
  if (stray) {
    throw new Error(
      `Parameter ${stray.paramCode} is not marked as business or control risk.`,
    );
  }
  if (!business.some((s) => s.weight > 0)) {
    throw new Error(
      "The risk matrix needs at least one active business risk parameter.",
    );
  }
  if (!control.some((s) => s.weight > 0)) {
    throw new Error(
      "The risk matrix needs at least one active control risk parameter.",
    );
  }
  return { business, control };
}

/** Weighted average of each group on the 1-5 scale, before any uplift. */
export function computeGroupScores(scores: RamGroupScoreInput[]): {
  businessRiskScore: number;
  controlRiskScore: number;
} {
  const { business, control } = splitGroups(scores);
  return {
    businessRiskScore: computeCompositeScore(business),
    controlRiskScore: computeCompositeScore(control),
  };
}

export function applyRepeatUplift(controlRiskScore: number): number {
  return round2(Math.min(controlRiskScore * REPEAT_UPLIFT_FACTOR, MAX_SCORE));
}

/** A parameter score as Prisma returns it, with its config. */
export interface SavedParamScore {
  score: unknown;
  paramConfig: { code: string; weight: unknown; category: string };
}

export function toGroupScoreInput(s: SavedParamScore): RamGroupScoreInput {
  return {
    paramCode: s.paramConfig.code,
    category: s.paramConfig.category,
    score: Number(s.score),
    weight: Number(s.paramConfig.weight),
  };
}

/**
 * The two final scores of a saved assessment. One computed before the matrix
 * has none stored, so they are worked out from its parameter scores. Null when
 * that is not possible: an unknown past must not read as a stable one.
 */
export function savedGroupScores(assessment: {
  businessRiskScore: unknown;
  controlRiskScore: unknown;
  repeatUpliftApplied: boolean;
  scores: SavedParamScore[];
}): { businessRiskScore: number; controlRiskScore: number } | null {
  if (
    assessment.businessRiskScore != null &&
    assessment.controlRiskScore != null
  ) {
    return {
      businessRiskScore: Number(assessment.businessRiskScore),
      controlRiskScore: Number(assessment.controlRiskScore),
    };
  }
  try {
    const group = computeGroupScores(assessment.scores.map(toGroupScoreInput));
    return {
      businessRiskScore: group.businessRiskScore,
      controlRiskScore: assessment.repeatUpliftApplied
        ? applyRepeatUplift(group.controlRiskScore)
        : group.controlRiskScore,
    };
  } catch {
    return null;
  }
}

export function deriveRiskTrend(
  current: number,
  previous: number | null,
): RiskTrend | null {
  if (previous === null) return null;
  const change = round2(current - previous);
  if (change >= TREND_THRESHOLD) return "INCREASING";
  if (change <= -TREND_THRESHOLD) return "DECREASING";
  return "STABLE";
}

export function ratingFrequency(rating: RiskRating): number {
  if (rating === "LOW") return DEFAULT_RAM_THRESHOLDS.lowFrequency;
  if (rating === "MEDIUM") return DEFAULT_RAM_THRESHOLDS.mediumFrequency;
  return DEFAULT_RAM_THRESHOLDS.highFrequency;
}

export function computeRamMatrix(input: {
  scores: RamGroupScoreInput[];
  repeatFindingCount?: number;
  previous?: PreviousAssessment | null;
}): RamMatrixResult {
  const { scores, repeatFindingCount = 0, previous = null } = input;
  const group = computeGroupScores(scores);
  const repeatUpliftApplied = repeatFindingCount > 0;

  const businessRiskScore = group.businessRiskScore;
  const rawControlRiskScore = group.controlRiskScore;
  const controlRiskScore = repeatUpliftApplied
    ? applyRepeatUplift(rawControlRiskScore)
    : rawControlRiskScore;

  const rawCompositeScore = computeCompositeScore(scores);
  const weightOf = (category: string) =>
    scores
      .filter((s) => s.category === category)
      .reduce((sum, s) => sum + s.weight, 0);
  const compositeScore = repeatUpliftApplied
    ? computeCompositeScore([
        {
          paramCode: "BUSINESS_RISK",
          score: businessRiskScore,
          weight: weightOf("BUSINESS_RISK"),
        },
        {
          paramCode: "CONTROL_RISK",
          score: controlRiskScore,
          weight: weightOf("CONTROL_RISK"),
        },
      ])
    : rawCompositeScore;

  const businessRiskLevel = deriveRiskCategory(businessRiskScore);
  const controlRiskLevel = deriveRiskCategory(controlRiskScore);
  const rating = RISK_MATRIX[businessRiskLevel][controlRiskLevel];

  return {
    businessRiskScore,
    controlRiskScore,
    rawControlRiskScore,
    businessRiskLevel,
    controlRiskLevel,
    businessRiskTrend: deriveRiskTrend(
      businessRiskScore,
      previous?.businessRiskScore ?? null,
    ),
    controlRiskTrend: deriveRiskTrend(
      controlRiskScore,
      previous?.controlRiskScore ?? null,
    ),
    trendComparedToYear: previous?.assessmentYear ?? null,
    rating,
    auditFrequency: ratingFrequency(rating),
    compositeScore,
    rawCompositeScore,
    repeatUpliftApplied,
    repeatFindingCount,
  };
}

/**
 * The branch's official rating. A branch last approved before the matrix has
 * only a cached composite, so it keeps the rating that score gives.
 */
export function branchRiskRating(branch: {
  ramRating: string | null;
  ramScore: number | null;
}): RiskRating {
  if (isRiskRating(branch.ramRating)) return branch.ramRating;
  return branch.ramScore === null ? "LOW" : deriveRiskCategory(branch.ramScore);
}

/**
 * Order for planning, highest first. RBI gives a Very High area whose risks are
 * increasing the same attention as an Extremely High one.
 */
export function planningRank(
  rating: RiskRating,
  riskIncreasing: boolean,
): number {
  if (rating === "VERY_HIGH" && riskIncreasing) {
    return RISK_RATINGS.indexOf("EXTREMELY_HIGH");
  }
  return RISK_RATINGS.indexOf(rating);
}

/**
 * True for an assessment computed before the risk matrix and not yet approved.
 * It has to be computed again, so its scores must stay editable: the active
 * parameters may have changed since it was scored.
 */
export function needsMatrixRecompute(assessment: {
  status: string;
  businessRiskLevel: string | null;
  controlRiskLevel: string | null;
}): boolean {
  return (
    assessment.status === "COMPUTED" &&
    (!assessment.businessRiskLevel || !assessment.controlRiskLevel)
  );
}
