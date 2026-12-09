/**
 * Coefficients for the M11 predictive branch-risk score (SDD p.48 "RAM
 * category prediction"). Consumed by src/lib/branch-risk-engine.ts.
 *
 * The score is a logistic model:
 *
 *   z = intercept + Σ coefficient_i × transform_i(feature_i)
 *   p = 1 / (1 + e^(−z))   — probability the branch is rated Moderate/Poor
 *                            (or moves to a higher RAM category) at its next
 *                            audit
 *
 * The values below are expert-set priors, chosen so that a branch with a
 * Very Good rating and no adverse history lands near 3 %, a Satisfactory
 * branch with a couple of repeats and overdue items near 50 %, and a Poor
 * branch with heavy overdue compliance above 95 %. They are NOT fitted to
 * any bank's data. Treat the output as a ranking aid until recalibrated.
 *
 * ─── How to recalibrate (no training pipeline in the product) ──────────────
 *
 * 1. Export one row per completed branch audit, ordered by date, with the
 *    features as they stood BEFORE that audit started:
 *      prior_rating      — rating band of the previous audit
 *      repeat_findings   — observations at the branch with a repeat link
 *      overdue_compliance — compliance items past due and not closed
 *      ram_composite     — latest approved RAM composite (0–5)
 *    and the outcome of that audit:
 *      y = 1 if the audit was rated MODERATE or POOR (or the RAM category
 *          rose), else 0.
 *    At least ~10 outcome=1 rows per feature (≥ 40 here) keeps the fit
 *    stable; a UCB with fewer audits should pool two or three years.
 * 2. Apply the same transforms as transformFeature() in branch-risk-engine.ts
 *    (rating → 0..1 risk, counts → ln(1 + n), RAM → composite / 5).
 * 3. Fit an ordinary logistic regression on the transformed columns, e.g.
 *    R: glm(y ~ rating + repeats + overdue + ram, family = binomial)
 *    Python: statsmodels.Logit(y, sm.add_constant(X)).fit()
 *    or the LOGEST/Solver approach in a spreadsheet.
 * 4. Check it on the most recent year held out of the fit (AUC ≥ 0.7 and
 *    a calibration plot that roughly follows the diagonal). If a
 *    coefficient's sign flips against intuition, prefer the prior value.
 * 5. Paste the intercept and coefficients below, bump `version`, and note
 *    the data window in `calibratedOn`. The unit test in
 *    src/lib/__tests__/branch-risk-engine.test.ts pins the shape, not the
 *    numbers; update its expected probabilities alongside.
 */

export const RATING_RISK: Record<string, number> = {
  VERY_GOOD: 0,
  GOOD: 0.25,
  SATISFACTORY: 0.5,
  MODERATE: 0.75,
  POOR: 1,
};

export type BranchRiskFeatureKey =
  "priorRating" | "repeatFindings" | "overdueCompliance" | "ramComposite";

export interface BranchRiskModel {
  version: string;
  calibratedOn: string | null;
  intercept: number;
  coefficients: Record<BranchRiskFeatureKey, number>;
  /** Transformed value used when a feature is unknown for a branch. */
  imputed: Record<BranchRiskFeatureKey, number>;
  labels: Record<BranchRiskFeatureKey, string>;
  /** Probability bands, checked from the top. */
  bands: { min: number; label: "High" | "Elevated" | "Low" }[];
}

export const BRANCH_RISK_MODEL: BranchRiskModel = {
  version: "prior-2026-12",
  calibratedOn: null,
  intercept: -4,
  coefficients: {
    priorRating: 2.5,
    repeatFindings: 0.8,
    overdueCompliance: 0.6,
    ramComposite: 2.0,
  },
  imputed: {
    priorRating: 0.5, // Satisfactory
    repeatFindings: 0,
    overdueCompliance: 0,
    ramComposite: 0.5, // 2.5 on the 0–5 scale
  },
  labels: {
    priorRating: "Prior audit rating",
    repeatFindings: "Repeat findings",
    overdueCompliance: "Overdue compliance items",
    ramComposite: "RAM composite score",
  },
  bands: [
    { min: 0.7, label: "High" },
    { min: 0.4, label: "Elevated" },
    { min: 0, label: "Low" },
  ],
};
