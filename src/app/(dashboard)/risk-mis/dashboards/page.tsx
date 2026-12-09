import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getRegulatoryMetricQuarters,
  getRiskMisView,
} from "@/data-access/risk-mis";
import {
  getHousekeepingSummary,
  getLatestHousekeepingPeriod,
} from "@/data-access/housekeeping";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { monthPeriodLabel } from "@/lib/housekeeping-engine";
import {
  buildQuarterSeries,
  crarMinimum,
  parseQuarterParam,
  quarterFromOrdinal,
  quarterLabel,
  quarterOfDate,
  quarterOrdinal,
  quarterParam,
  type EvaluatedDashboard,
  type QuarterRef,
} from "@/lib/risk-mis-engine";
import { RiskMisSubnav } from "@/components/risk-mis/risk-mis-subnav";
import { visibleRiskMisSections } from "@/components/risk-mis/visible-sections";
import {
  RagWord,
  linkClass,
  mutedText,
  thClass,
  trClass,
} from "@/components/risk-mis/rag-word";
import { formatMetricValue } from "@/components/risk-mis/format";
import {
  TrendChart,
  ValueBarChart,
} from "@/components/risk-mis/risk-mis-charts";

const TIER_LABEL = {
  TIER_1: "Tier 1",
  TIER_2: "Tier 2",
  TIER_3: "Tier 3",
  TIER_4: "Tier 4",
} as const;

function MetricRegister({ dashboard }: { dashboard: EvaluatedDashboard }) {
  return (
    <table className="w-full border-collapse text-[13px] tabular-nums">
      <thead>
        <tr>
          <th className={thClass}>Metric</th>
          <th className={`${thClass} text-right`}>Value</th>
          <th className={`${thClass} text-right`}>Limit</th>
          <th className={thClass}>Basis</th>
          <th className={thClass}>Status</th>
        </tr>
      </thead>
      <tbody>
        {dashboard.metrics.map((m) => (
          <tr key={m.key} className={trClass}>
            <td className="py-2 pr-3">{m.label}</td>
            <td className="py-2 pr-3 text-right">
              {formatMetricValue(m.unit, m.value)}
            </td>
            <td className={`py-2 pr-3 text-right ${mutedText}`}>
              {m.limit == null
                ? "—"
                : `${m.direction === "MIN" ? "≥" : "≤"} ${formatMetricValue(m.unit, m.limit)}`}
            </td>
            <td className={`py-2 pr-3 text-[12.5px] ${mutedText}`}>
              {m.basis ?? ""}
            </td>
            <td className="py-2">
              {m.direction ? (
                <RagWord rag={m.rag} empty="Not entered" />
              ) : (
                <span
                  className={`text-[11px] tracking-[0.06em] uppercase ${mutedText}`}
                >
                  {m.value == null ? "Not entered" : "Monitored"}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function RiskMisDashboardsPage({
  searchParams,
}: {
  searchParams: Promise<{ quarter?: string }>;
}) {
  const session = await requirePermission("risk_mis:read");
  await requireFeature(MODULE_FLAGS.riskMis);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "risk_mis:manage");

  const { quarter: quarterQuery } = await searchParams;
  const quarters = await getRegulatoryMetricQuarters(tenantId);
  const quarter: QuarterRef =
    parseQuarterParam(quarterQuery) ?? quarters[0] ?? quarterOfDate(new Date());
  const view = await getRiskMisView(tenantId, quarter);
  const today = new Date();
  const hkPeriod = await getLatestHousekeepingPeriod(
    tenantId,
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`,
  );
  const hk = hkPeriod ? await getHousekeepingSummary(tenantId, hkPeriod) : null;

  const ord = quarterOrdinal(quarter);
  const prev = quarterFromOrdinal(ord - 1);
  const next = quarterFromOrdinal(ord + 1);
  const series = (keys: string[]) =>
    buildQuarterSeries(view.history, keys, quarter, 8);
  const v = view.values;
  const by = Object.fromEntries(view.dashboards.map((d) => [d.id, d]));
  const minimum = crarMinimum(view.tier);

  const charts: Record<string, React.ReactNode> = {
    CAPITAL: (
      <TrendChart
        title="CRAR and Tier 1 ratio, last eight quarters"
        data={series(["CRAR_PCT", "TIER1_RATIO_PCT"])}
        series={[
          { key: "CRAR_PCT", label: "CRAR" },
          { key: "TIER1_RATIO_PCT", label: "Tier 1 ratio" },
        ]}
        reference={{ value: minimum, label: `Minimum ${minimum}%` }}
      />
    ),
    ASSET_QUALITY: (
      <div className="grid gap-6 lg:grid-cols-2">
        <TrendChart
          title="Gross and net NPA, last eight quarters"
          data={series(["GNPA_PCT", "NNPA_PCT"])}
          series={[
            { key: "GNPA_PCT", label: "Gross NPA" },
            { key: "NNPA_PCT", label: "Net NPA" },
          ]}
        />
        <ValueBarChart
          title="SMA pipeline (₹)"
          data={[
            { name: "SMA-0", value: v.SMA0_AMOUNT ?? null },
            { name: "SMA-1", value: v.SMA1_AMOUNT ?? null },
            { name: "SMA-2", value: v.SMA2_AMOUNT ?? null },
          ]}
        />
      </div>
    ),
    LIQUIDITY: (
      <TrendChart
        title="SLR maintained against SLR required"
        data={series(["SLR_MAINTAINED_PCT", "SLR_REQUIRED_PCT"])}
        series={[
          { key: "SLR_MAINTAINED_PCT", label: "Maintained" },
          { key: "SLR_REQUIRED_PCT", label: "Required" },
        ]}
      />
    ),
    INVESTMENT: (
      <ValueBarChart
        title="Portfolio composition (₹)"
        data={[
          { name: "SLR", value: v.SLR_PORTFOLIO ?? null },
          { name: "Non-SLR", value: v.NON_SLR_PORTFOLIO ?? null },
        ]}
      />
    ),
    OPERATIONAL: (
      <ValueBarChart
        title="Incidents this quarter"
        data={[
          { name: "Frauds", value: v.FRAUD_CASES ?? null },
          { name: "Staff issues", value: v.STAFF_ISSUES ?? null },
          { name: "IT incidents", value: v.IT_INCIDENTS ?? null },
        ]}
      />
    ),
    CONCENTRATION: (
      <ValueBarChart
        title="Concentration, share of total advances"
        unit="%"
        data={[
          { name: "Top 10", value: v.TOP10_BORROWERS_PCT ?? null },
          { name: "Top 20", value: v.TOP20_BORROWERS_PCT ?? null },
          { name: "Largest sector", value: v.LARGEST_SECTOR_PCT ?? null },
        ]}
      />
    ),
  };

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-[27px]">Risk management MIS</h1>
        <p className={`text-[13px] ${mutedText}`}>
          {view.bankName} · {quarterLabel(quarter)} · {TIER_LABEL[view.tier]}{" "}
          UCB · for the Risk Management Committee and the Board
        </p>
      </div>
      <RiskMisSubnav
        current="dashboards"
        visible={visibleRiskMisSections(session.user.roles)}
      />

      <div className="flex flex-wrap items-center gap-4 text-[13px]">
        <Link
          href={`/risk-mis/dashboards?quarter=${quarterParam(prev)}`}
          className={linkClass}
        >
          Previous: {quarterLabel(prev)}
        </Link>
        <Link
          href={`/risk-mis/dashboards?quarter=${quarterParam(next)}`}
          className={linkClass}
        >
          Next: {quarterLabel(next)}
        </Link>
        {canManage && (
          <Link
            href={`/risk-mis/dashboards/inputs?quarter=${quarterParam(quarter)}`}
            className={linkClass}
          >
            Enter figures for {quarterLabel(quarter)}
          </Link>
        )}
        <span className={mutedText}>
          {view.lastUpdatedAt
            ? `Last updated ${view.lastUpdatedAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`
            : "No figures entered for this quarter"}
        </span>
      </div>

      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading" className="text-[16px] font-semibold">
          Summary
        </h2>
        <table className="mt-1 w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={thClass}>Dashboard</th>
              <th className={thClass}>RBI alignment</th>
              <th className={`${thClass} text-right`}>Figures entered</th>
              <th className={`${thClass} text-right`}>Limit breaches</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {view.dashboards.map((d) => (
              <tr key={d.id} className={trClass}>
                <td className="py-2 pr-3">
                  <a href={`#${d.id}`} className={linkClass}>
                    {d.title}
                  </a>
                </td>
                <td className={`py-2 pr-3 ${mutedText}`}>{d.alignment}</td>
                <td className="py-2 pr-3 text-right">
                  {d.entered} of {d.metrics.length}
                </td>
                <td className="py-2 pr-3 text-right">{d.breaches}</td>
                <td className="py-2">
                  <RagWord rag={d.rag} empty="No limit checked" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {view.dashboards.map((d) => (
        <section
          key={d.id}
          id={d.id}
          aria-labelledby={`${d.id}-heading`}
          className="space-y-3 border-t border-[color:hsl(var(--foreground))] pt-4"
        >
          <div>
            <h2 id={`${d.id}-heading`} className="text-[16px] font-semibold">
              {d.title}
            </h2>
            <p className={`text-[12.5px] ${mutedText}`}>{d.alignment}</p>
          </div>
          <MetricRegister dashboard={by[d.id]} />
          {d.id === "OPERATIONAL" && (
            <p className="text-[13px]">
              Housekeeping health:{" "}
              {hk && hk.healthPercent != null ? (
                <>
                  {hk.healthPercent}% of reporting branches green (
                  {monthPeriodLabel(hk.period)}; {hk.branchesByRag.RED} red,{" "}
                  {hk.branchesByRag.AMBER} amber).{" "}
                  <Link href="/risk-mis/housekeeping" className={linkClass}>
                    Housekeeping detail
                  </Link>
                </>
              ) : (
                <span className={mutedText}>no housekeeping readings yet.</span>
              )}
            </p>
          )}
          {charts[d.id]}
        </section>
      ))}

      <p className={`text-[12.5px] ${mutedText}`}>
        Limits marked “Default” are starting appetite settings, not RBI
        prescriptions; confirm them against the Board-approved risk policy. The
        CRAR minimum follows the bank’s UCB tier.
      </p>
    </div>
  );
}
