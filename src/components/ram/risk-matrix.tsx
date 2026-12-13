import {
  RISK_MATRIX,
  riskRatingLabel,
  type RiskLevel,
} from "@/lib/ram-risk-matrix";
import { cn } from "@/lib/utils";

const CONTROL_LEVELS: RiskLevel[] = ["LOW", "MEDIUM", "HIGH"];
const BUSINESS_LEVELS: RiskLevel[] = ["HIGH", "MEDIUM", "LOW"];

/** The nine-cell risk matrix with the branch's own cell marked. */
export function RiskMatrix({
  businessRiskLevel,
  controlRiskLevel,
}: {
  businessRiskLevel: RiskLevel;
  controlRiskLevel: RiskLevel;
}) {
  return (
    <table className="w-full max-w-xl border-collapse text-sm">
      <caption className="text-muted-foreground mb-2 text-left text-[13px]">
        Business risk down, control risk across
      </caption>
      <thead>
        <tr className="border-foreground border-b">
          <th scope="col" className="px-2 py-2 text-left font-medium">
            <span className="sr-only">Business risk</span>
          </th>
          {CONTROL_LEVELS.map((control) => (
            <th
              key={control}
              scope="col"
              className="text-muted-foreground px-2 py-2 text-left text-[13px] font-medium"
            >
              {riskRatingLabel(control)} control risk
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {BUSINESS_LEVELS.map((business) => (
          <tr key={business} className="border-border border-b">
            <th
              scope="row"
              className="text-muted-foreground px-2 py-2 text-left text-[13px] font-medium"
            >
              {riskRatingLabel(business)} business risk
            </th>
            {CONTROL_LEVELS.map((control) => {
              const here =
                business === businessRiskLevel && control === controlRiskLevel;
              return (
                <td
                  key={control}
                  aria-current={here ? "true" : undefined}
                  className={cn(
                    "px-2 py-2",
                    here && "outline-foreground font-semibold outline-2",
                  )}
                >
                  {riskRatingLabel(RISK_MATRIX[business][control])}
                  {here && (
                    <span className="block text-[12.5px] font-normal">
                      This branch
                    </span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
