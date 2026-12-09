/**
 * Enterprise risk register arithmetic (SDD M8, pp. 42–43).
 *
 * Pure: takes values, returns values. No Prisma, no clock.
 *
 * - Inherent score: geometric mean of likelihood and impact, so a 1–5 by 1–5
 *   assessment stays on the SDD's 1–5 scale (sqrt(5 × 5) = 5, sqrt(1 × 1) = 1).
 * - Residual score: inherent × the residual multiplier for the control
 *   effectiveness rating, floored at 1 (a risk never scores below the scale).
 * - KRI breach status from a two-threshold band and a direction.
 * - Entity composite risk: the worst of the entity's base score (RAM for a
 *   branch, the recorded score otherwise) and its risk-register score, where
 *   the register score is the worst open residual plus a capped KRI uplift.
 * - Plan inputs and what-if: composite → priority → audit frequency, using the
 *   same thresholds the RAM engine uses (12 / 18 / 24 months).
 */

import {
  DEFAULT_RAM_THRESHOLDS,
  deriveAuditFrequency,
  deriveRiskCategory,
  type RamThresholds,
} from "./ram-engine";

export const RISK_CATEGORIES = [
  "CREDIT",
  "OPERATIONAL",
  "COMPLIANCE",
  "STRATEGIC",
  "REPUTATIONAL",
  "CYBER",
  "LIQUIDITY",
  "MARKET",
] as const;
export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export const RISK_STATUSES = [
  "OPEN",
  "MITIGATED",
  "ACCEPTED",
  "CLOSED",
] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

export const CONTROL_EFFECTIVENESS = [
  "STRONG",
  "ADEQUATE",
  "WEAK",
  "NON_EXISTENT",
] as const;
export type ControlEffectiveness = (typeof CONTROL_EFFECTIVENESS)[number];

/** Share of inherent risk that remains after controls of each rating. */
export const RESIDUAL_MULTIPLIER: Record<ControlEffectiveness, number> = {
  STRONG: 0.4,
  ADEQUATE: 0.6,
  WEAK: 0.85,
  NON_EXISTENT: 1,
};

export const KRI_DIRECTIONS = ["HIGHER_IS_WORSE", "LOWER_IS_WORSE"] as const;
export type KriDirection = (typeof KRI_DIRECTIONS)[number];

export const KRI_STATUSES = ["NORMAL", "WARNING", "BREACH"] as const;
export type KriStatus = (typeof KRI_STATUSES)[number];

/** Risk → engagement linkage vocabulary (SDD p.43). */
export const THEMATIC_AREAS = [
  "CREDIT",
  "OPERATIONS",
  "COMPLIANCE",
  "IT",
  "GOVERNANCE",
] as const;
export const LINKAGE_TYPES = ["DIRECT", "THEMATIC", "COVERAGE"] as const;

export type Priority = "HIGH" | "MEDIUM" | "LOW";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampScale(n: number): number {
  return Math.min(5, Math.max(1, n));
}

function assertRating(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new RangeError(`${name} must be an integer from 1 to 5`);
  }
}

// ─── Inherent / residual ──────────────────────────────────────────────────

export function computeInherentScore(
  likelihood: number,
  impact: number,
): number {
  assertRating("likelihood", likelihood);
  assertRating("impact", impact);
  return round2(Math.sqrt(likelihood * impact));
}

export function computeResidualScore(
  inherentScore: number,
  effectiveness: ControlEffectiveness,
): number {
  return round2(clampScale(inherentScore * RESIDUAL_MULTIPLIER[effectiveness]));
}

export interface RiskScores {
  inherentScore: number;
  controlScore: number;
  residualScore: number;
}

/** The three stored scores for a risk, from its assessment inputs. */
export function scoreRisk(input: {
  likelihood: number;
  impact: number;
  controlEffectiveness: ControlEffectiveness;
}): RiskScores {
  const inherentScore = computeInherentScore(input.likelihood, input.impact);
  return {
    inherentScore,
    controlScore: RESIDUAL_MULTIPLIER[input.controlEffectiveness],
    residualScore: computeResidualScore(
      inherentScore,
      input.controlEffectiveness,
    ),
  };
}

// ─── KRI breach status ────────────────────────────────────────────────────

export interface KriThresholds {
  /** Lower edge of the warning band. */
  thresholdLow: number | null;
  /** Upper edge of the warning band. */
  thresholdHigh: number | null;
  direction: KriDirection;
}

/**
 * HIGHER_IS_WORSE: breach at >= high, warning at >= low.
 * LOWER_IS_WORSE: breach at <= low, warning at <= high.
 * A missing threshold never triggers its level. No value → NORMAL.
 */
export function computeKriStatus(
  value: number | null,
  t: KriThresholds,
): KriStatus {
  if (value === null || Number.isNaN(value)) return "NORMAL";
  const { thresholdLow: low, thresholdHigh: high } = t;
  if (t.direction === "HIGHER_IS_WORSE") {
    if (high !== null && value >= high) return "BREACH";
    if (low !== null && value >= low) return "WARNING";
    return "NORMAL";
  }
  if (low !== null && value <= low) return "BREACH";
  if (high !== null && value <= high) return "WARNING";
  return "NORMAL";
}

/** Thresholds must form a band: low <= high when both are present. */
export function validateKriThresholds(t: {
  thresholdLow: number | null;
  thresholdHigh: number | null;
}): string | null {
  if (
    t.thresholdLow !== null &&
    t.thresholdHigh !== null &&
    t.thresholdLow > t.thresholdHigh
  ) {
    return "The lower threshold must not exceed the upper threshold";
  }
  return null;
}

/** True when a new reading moves a KRI into BREACH from any other state. */
export function isNewBreach(previous: string, next: KriStatus): boolean {
  return next === "BREACH" && previous !== "BREACH";
}

// ─── Entity composite risk ────────────────────────────────────────────────

export const KRI_UPLIFT = { WARNING: 0.25, BREACH: 0.5, CAP: 1 } as const;

export interface EntityRiskInput {
  /** RAM score for a branch entity, the recorded score otherwise. */
  baseScore: number | null;
  risks: {
    residualScore: number;
    status: string;
    kriStatuses: string[];
  }[];
}

export interface EntityRiskResult {
  compositeScore: number | null;
  registerScore: number | null;
  kriUplift: number;
  driver: "BASE" | "REGISTER" | "NONE";
}

/**
 * Only OPEN and ACCEPTED risks count: MITIGATED and CLOSED risks no longer
 * carry exposure the audit plan should chase.
 */
export function computeEntityRisk(input: EntityRiskInput): EntityRiskResult {
  const live = input.risks.filter(
    (r) => r.status === "OPEN" || r.status === "ACCEPTED",
  );
  let kriUplift = 0;
  for (const r of live) {
    for (const s of r.kriStatuses) {
      if (s === "BREACH") kriUplift += KRI_UPLIFT.BREACH;
      else if (s === "WARNING") kriUplift += KRI_UPLIFT.WARNING;
    }
  }
  kriUplift = Math.min(KRI_UPLIFT.CAP, kriUplift);

  const registerScore =
    live.length > 0
      ? round2(
          clampScale(Math.max(...live.map((r) => r.residualScore)) + kriUplift),
        )
      : null;

  const base = input.baseScore;
  if (registerScore === null && base === null) {
    return { compositeScore: null, registerScore, kriUplift, driver: "NONE" };
  }
  if (registerScore === null || (base !== null && base >= registerScore)) {
    return {
      compositeScore: round2(base as number),
      registerScore,
      kriUplift,
      driver: "BASE",
    };
  }
  return {
    compositeScore: registerScore,
    registerScore,
    kriUplift,
    driver: "REGISTER",
  };
}

export interface PlanInput {
  compositeScore: number | null;
  priority: Priority;
  frequencyMonths: number;
  auditsPerYear: number;
}

/**
 * Composite → priority and RBIA frequency. An entity with no score at all is
 * planned as LOW (24 months), matching the existing plan simulation.
 */
export function derivePlanInput(
  compositeScore: number | null,
  thresholds: RamThresholds = DEFAULT_RAM_THRESHOLDS,
): PlanInput {
  const priority: Priority =
    compositeScore === null
      ? "LOW"
      : deriveRiskCategory(compositeScore, thresholds);
  const frequencyMonths = deriveAuditFrequency(priority, thresholds);
  return {
    compositeScore,
    priority,
    frequencyMonths,
    auditsPerYear: round2(12 / frequencyMonths),
  };
}

// ─── What-if simulation ───────────────────────────────────────────────────

export interface SimulationEntity {
  id: string;
  name: string;
  baseScore: number | null;
  risks: {
    id: string;
    likelihood: number;
    impact: number;
    controlEffectiveness: ControlEffectiveness;
    status: string;
    kriStatuses: string[];
  }[];
}

export interface SimulationScenario {
  /** Per-risk changes to the assessment inputs. */
  riskOverrides?: Record<
    string,
    Partial<{
      likelihood: number;
      impact: number;
      controlEffectiveness: ControlEffectiveness;
    }>
  >;
  /**
   * Per-entity percentage worsening of the composite score, e.g. 20 for
   * "NPA up 20% at this branch". Applied after risk overrides; capped at 5.
   */
  entityUpliftPct?: Record<string, number>;
}

export interface SimulationRow {
  entityId: string;
  name: string;
  original: PlanInput;
  simulated: PlanInput;
  changed: boolean;
}

export interface SimulationSummary {
  entitiesChanged: number;
  newlyHighPriority: number;
  /** Simulated minus original audits per year across all entities. */
  additionalAuditsPerYear: number;
}

function entityComposite(
  e: SimulationEntity,
  overrides: SimulationScenario["riskOverrides"] = {},
): number | null {
  return computeEntityRisk({
    baseScore: e.baseScore,
    risks: e.risks.map((r) => {
      const o = overrides[r.id] ?? {};
      const scores = scoreRisk({
        likelihood: o.likelihood ?? r.likelihood,
        impact: o.impact ?? r.impact,
        controlEffectiveness: o.controlEffectiveness ?? r.controlEffectiveness,
      });
      return {
        residualScore: scores.residualScore,
        status: r.status,
        kriStatuses: r.kriStatuses,
      };
    }),
  }).compositeScore;
}

export function simulateWhatIf(
  entities: SimulationEntity[],
  scenario: SimulationScenario,
  thresholds: RamThresholds = DEFAULT_RAM_THRESHOLDS,
): { rows: SimulationRow[]; summary: SimulationSummary } {
  const rows = entities.map((e) => {
    const originalScore = entityComposite(e);
    let simulatedScore = entityComposite(e, scenario.riskOverrides);
    const pct = scenario.entityUpliftPct?.[e.id];
    if (pct && simulatedScore !== null) {
      simulatedScore = round2(clampScale(simulatedScore * (1 + pct / 100)));
    }
    const original = derivePlanInput(originalScore, thresholds);
    const simulated = derivePlanInput(simulatedScore, thresholds);
    return {
      entityId: e.id,
      name: e.name,
      original,
      simulated,
      changed:
        original.compositeScore !== simulated.compositeScore ||
        original.frequencyMonths !== simulated.frequencyMonths,
    };
  });

  const summary: SimulationSummary = {
    entitiesChanged: rows.filter(
      (r) => r.original.frequencyMonths !== r.simulated.frequencyMonths,
    ).length,
    newlyHighPriority: rows.filter(
      (r) => r.original.priority !== "HIGH" && r.simulated.priority === "HIGH",
    ).length,
    additionalAuditsPerYear: round2(
      rows.reduce(
        (sum, r) => sum + r.simulated.auditsPerYear - r.original.auditsPerYear,
        0,
      ),
    ),
  };
  return { rows, summary };
}
