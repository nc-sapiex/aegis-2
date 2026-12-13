import {
  RISK_TREND_LABELS,
  riskRatingLabel,
  TREND_THRESHOLD,
  type RiskLevel,
  type RiskTrend,
} from "@/lib/ram-risk-matrix";
import { RiskMatrix } from "./risk-matrix";
import { RiskRating } from "./risk-rating";
import { RepeatUpliftIndicator } from "./repeat-uplift-indicator";

export interface RamMatrixView {
  businessRiskScore: number;
  controlRiskScore: number;
  rawControlRiskScore: number;
  businessRiskLevel: RiskLevel;
  controlRiskLevel: RiskLevel;
  businessRiskTrend: RiskTrend | null;
  controlRiskTrend: RiskTrend | null;
  trendComparedToYear: string | null;
}

interface RamResultCardProps {
  compositeScore: number;
  riskCategory: string;
  auditFrequency: number;
  status: string;
  repeatUpliftApplied: boolean;
  repeatFindingCount: number;
  /** Null for an assessment computed before the risk matrix. */
  matrix: RamMatrixView | null;
}

function trendText(trend: RiskTrend | null, comparedToYear: string | null) {
  if (!trend || !comparedToYear) return "No earlier assessment";
  return `${RISK_TREND_LABELS[trend]} since ${comparedToYear}`;
}

export function RamResultCard({
  compositeScore,
  riskCategory,
  auditFrequency,
  status,
  repeatUpliftApplied,
  repeatFindingCount,
  matrix,
}: RamResultCardProps) {
  return (
    <section
      aria-labelledby="ram-result"
      className="border-foreground space-y-6 border-t pt-4"
    >
      <div>
        <h2 id="ram-result" className="text-base font-semibold">
          Risk rating: <RiskRating rating={riskCategory} />
        </h2>
        <p className="text-muted-foreground text-sm">
          Audit every {auditFrequency} months
        </p>
      </div>

      {matrix ? (
        <>
          {repeatUpliftApplied && (
            <RepeatUpliftIndicator
              applied
              repeatCount={repeatFindingCount}
              rawScore={matrix.rawControlRiskScore}
              adjustedScore={matrix.controlRiskScore}
            />
          )}

          <table className="w-full max-w-xl border-collapse text-sm tabular-nums">
            <thead>
              <tr className="border-foreground text-muted-foreground border-b text-left text-[13px]">
                <th scope="col" className="px-2 py-2 font-medium">
                  Risk
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Score
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Level
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Trend
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [
                    "Business risk",
                    matrix.businessRiskScore,
                    matrix.businessRiskLevel,
                    matrix.businessRiskTrend,
                  ],
                  [
                    "Control risk",
                    matrix.controlRiskScore,
                    matrix.controlRiskLevel,
                    matrix.controlRiskTrend,
                  ],
                ] as const
              ).map(([name, score, level, trend]) => (
                <tr key={name} className="border-border border-b">
                  <th scope="row" className="px-2 py-2 text-left font-medium">
                    {name}
                  </th>
                  <td className="px-2 py-2 text-right">{score.toFixed(2)}</td>
                  <td className="px-2 py-2">{riskRatingLabel(level)}</td>
                  <td className="px-2 py-2">
                    {trendText(trend, matrix.trendComparedToYear)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <RiskMatrix
            businessRiskLevel={matrix.businessRiskLevel}
            controlRiskLevel={matrix.controlRiskLevel}
          />

          <p className="text-muted-foreground max-w-prose text-[13px]">
            Each score is the weighted average of its parameters, from 1 to 5.
            Below 2.5 is Low, above 3.5 is High. A change of {TREND_THRESHOLD}{" "}
            or more from the last approved assessment of an earlier year counts
            as increasing or decreasing. The overall average is{" "}
            {compositeScore.toFixed(2)}, shown for reference only.
          </p>
        </>
      ) : (
        <p className="max-w-prose text-sm">
          {status === "COMPUTED"
            ? "This assessment was computed before the risk matrix was added. Compute it again before it is approved."
            : `Rated before the risk matrix was added, from an overall average of ${compositeScore.toFixed(2)}.`}
        </p>
      )}
    </section>
  );
}
