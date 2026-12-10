import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  ANOMALY_FEATURE_LABELS,
  getAnomalyInputs,
  getBranchRiskFeatures,
  getObservationCorpus,
} from "@/data-access/ai-insights";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  createSeededRng,
  detectAnomalies,
  quarterStart,
} from "@/lib/anomaly-engine";
import { rankBranchRisk } from "@/lib/branch-risk-engine";
import { BRANCH_RISK_MODEL } from "@/lib/branch-risk-model";
import { topThemes } from "@/lib/text-analytics-engine";
import {
  AnomaliesTable,
  PredictedRiskTable,
  ThemesTable,
} from "@/components/ai-insights/insights-tables";

/**
 * Fixed seed for the isolation forest: the same data always yields the same
 * ranking, so two people opening the page see the same list.
 */
const INSIGHTS_SEED = 20261209;
const MAX_ANOMALIES = 25;

/** M11 AI & Advanced Analytics (SDD p.48): anomalies, themes, predicted risk. */
export default async function InsightsPage() {
  const session = await requirePermission("ai_insights:read");
  await requireFeature(MODULE_FLAGS.aiAnalytics);
  const tenantId = session.user.tenantId;
  const asOf = new Date();

  const [anomalyInputs, riskFeatures, corpus] = await Promise.all([
    getAnomalyInputs(tenantId, asOf),
    getBranchRiskFeatures(tenantId, asOf),
    getObservationCorpus(tenantId, { recentSince: quarterStart(asOf, 3) }),
  ]);

  const anomalies = detectAnomalies(
    { ...anomalyInputs, featureLabels: ANOMALY_FEATURE_LABELS },
    createSeededRng(INSIGHTS_SEED),
  ).slice(0, MAX_ANOMALIES);
  const predictions = rankBranchRisk(riskFeatures);
  const themes = topThemes(
    corpus.map((o) => ({
      id: o.id,
      text: `${o.title} ${o.description}`,
      group: o.branchId ?? "none",
      recent: o.recent,
    })),
    { k: 12 },
  );

  return (
    <div className="max-w-6xl space-y-8">
      <header className="space-y-1">
        <h1 className="font-[family-name:var(--font-dm-serif)] text-[27px] leading-tight">
          Insights
        </h1>
        <p className="text-muted-foreground text-[13px]">
          Statistics on this bank&apos;s own audit data, recomputed on every
          visit. Nothing leaves the server and no external service is called.
          Use these as prompts for audit planning, not as findings.
        </p>
      </header>

      <PredictedRiskTable
        predictions={predictions}
        modelVersion={BRANCH_RISK_MODEL.version}
      />
      <AnomaliesTable anomalies={anomalies} />
      <ThemesTable themes={themes} />
    </div>
  );
}
