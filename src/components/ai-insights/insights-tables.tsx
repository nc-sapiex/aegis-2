import type { Anomaly, AnomalyMethod } from "@/lib/anomaly-engine";
import type { BranchRiskPrediction } from "@/lib/branch-risk-engine";
import type { Theme } from "@/lib/text-analytics-engine";
import { cn } from "@/lib/utils";

const TH =
  "text-muted-foreground border-foreground border-b px-1.5 py-2 text-left text-[12px] font-medium";
const TD = "border-border border-b px-1.5 py-2.5 align-top";

function SectionHeading({
  id,
  title,
  meta,
}: {
  id: string;
  title: string;
  meta: string;
}) {
  return (
    <div className="border-foreground flex items-baseline justify-between border-t pt-3 pb-2">
      <h2 id={id} className="text-[17px] font-semibold">
        {title}
      </h2>
      <span className="text-muted-foreground text-[12.5px]">{meta}</span>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground border-border border-b py-6 text-[13px]">
      {children}
    </p>
  );
}

const BAND_INK: Record<BranchRiskPrediction["band"], string> = {
  High: "text-destructive",
  Elevated: "text-warning",
  Low: "text-muted-foreground",
};

export function PredictedRiskTable({
  predictions,
  modelVersion,
}: {
  predictions: BranchRiskPrediction[];
  modelVersion: string;
}) {
  return (
    <section aria-labelledby="predicted-risk">
      <SectionHeading
        id="predicted-risk"
        title="Predicted branch risk"
        meta={`Logistic model ${modelVersion} · likelihood of a Moderate or Poor outcome at the next audit`}
      />
      {predictions.length === 0 ? (
        <Empty>No branches to score yet.</Empty>
      ) : (
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={TH}>Branch</th>
              <th className={cn(TH, "text-right")}>Likelihood</th>
              <th className={TH}>Band</th>
              <th className={TH}>Contributing factors</th>
            </tr>
          </thead>
          <tbody>
            {predictions.map((p) => (
              <tr key={p.branchId}>
                <td className={cn(TD, "font-medium")}>{p.branchName}</td>
                <td className={cn(TD, "text-right")}>
                  {Math.round(p.probability * 100)}%
                </td>
                <td className={TD}>
                  <span
                    className={cn(
                      "text-[11px] tracking-[0.06em] uppercase",
                      BAND_INK[p.band],
                    )}
                  >
                    {p.band}
                  </span>
                </td>
                <td className={TD}>
                  <ul className="text-muted-foreground space-y-0.5 text-[12.5px]">
                    {p.contributions.map((c) => (
                      <li key={c.feature}>
                        <span className="text-foreground">{c.label}</span>{" "}
                        {c.rawValue}
                        {c.imputed ? " (assumed)" : ""} ·{" "}
                        {c.contribution >= 0 ? "+" : ""}
                        {c.contribution.toFixed(2)}
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const METHOD_LABEL: Record<AnomalyMethod, string> = {
  temporal: "Own history",
  peer: "Peer branches",
  isolation_forest: "Isolation forest",
};

export function AnomaliesTable({ anomalies }: { anomalies: Anomaly[] }) {
  return (
    <section aria-labelledby="anomalies">
      <SectionHeading
        id="anomalies"
        title="Anomalies"
        meta="Robust z-score (median / MAD) and isolation forest, ranked by strength"
      />
      {anomalies.length === 0 ? (
        <Empty>
          No branch stands out on observations, overdue compliance, cash
          differences or RAM parameters.
        </Empty>
      ) : (
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={TH}>Branch</th>
              <th className={TH}>Indicator</th>
              <th className={TH}>Compared with</th>
              <th className={cn(TH, "text-right")}>Strength</th>
              <th className={TH}>Explanation</th>
            </tr>
          </thead>
          <tbody>
            {anomalies.map((a) => (
              <tr key={a.id}>
                <td className={cn(TD, "font-medium")}>{a.branchName}</td>
                <td className={TD}>
                  {a.metricLabel}
                  {a.period && (
                    <span className="text-muted-foreground block text-[12.5px]">
                      {a.period}
                    </span>
                  )}
                </td>
                <td className={cn(TD, "text-[12.5px]")}>
                  {a.methods.map((m) => METHOD_LABEL[m]).join(", ")}
                </td>
                <td className={cn(TD, "text-right")}>
                  {a.strength.toFixed(2)}
                </td>
                <td className={cn(TD, "text-muted-foreground text-[12.5px]")}>
                  {a.explanation}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function ThemesTable({ themes }: { themes: Theme[] }) {
  return (
    <section aria-labelledby="themes">
      <SectionHeading
        id="themes"
        title="Recurring themes"
        meta="TF-IDF over observation titles and descriptions"
      />
      {themes.length === 0 ? (
        <Empty>
          Not enough observations across branches to find recurring themes.
        </Empty>
      ) : (
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={TH}>Theme</th>
              <th className={cn(TH, "text-right")}>Observations</th>
              <th className={cn(TH, "text-right")}>Branches</th>
              <th className={cn(TH, "text-right")}>Latest cycle</th>
              <th className={TH}>Trend</th>
            </tr>
          </thead>
          <tbody>
            {themes.map((t) => (
              <tr key={t.term}>
                <td className={cn(TD, "font-medium")}>{t.term}</td>
                <td className={cn(TD, "text-right")}>{t.docCount}</td>
                <td className={cn(TD, "text-right")}>{t.groupCount}</td>
                <td className={cn(TD, "text-right")}>{t.recentCount}</td>
                <td className={TD}>
                  {t.emerging ? (
                    <span className="text-warning text-[11px] tracking-[0.06em] uppercase">
                      Emerging
                    </span>
                  ) : (
                    <span className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
                      Recurring
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
