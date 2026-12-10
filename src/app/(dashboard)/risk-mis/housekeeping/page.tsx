import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getHousekeepingBranches,
  getHousekeepingPeriods,
  getHousekeepingReadings,
  getHousekeepingThresholdTable,
} from "@/data-access/housekeeping";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { formatAmount } from "@/lib/format-amount";
import {
  HOUSEKEEPING_METRICS,
  getMetricDefinition,
  isMonthPeriod,
  monthPeriodLabel,
  summariseHousekeeping,
  type EvaluatedReading,
} from "@/lib/housekeeping-engine";
import { RiskMisSubnav } from "@/components/risk-mis/risk-mis-subnav";
import { visibleRiskMisSections } from "@/components/risk-mis/visible-sections";
import {
  RagWord,
  buttonClass,
  inputClass,
  linkClass,
  mutedText,
  thClass,
  trClass,
} from "@/components/risk-mis/rag-word";
import { HousekeepingRagChart } from "@/components/risk-mis/risk-mis-charts";
import {
  HousekeepingManagePanel,
  HousekeepingThresholds,
} from "@/components/risk-mis/housekeeping-manage-panel";

function measureText(e: EvaluatedReading): string {
  return e.measures
    .filter((m) => m.value != null)
    .map((m) =>
      m.measure === "AMOUNT"
        ? formatAmount(m.value as number)
        : m.measure === "AGE_DAYS"
          ? `${m.value} d`
          : String(m.value),
    )
    .join(" · ");
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default async function HousekeepingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const session = await requirePermission("housekeeping:read");
  await requireFeature(MODULE_FLAGS.riskMis);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "housekeeping:manage");

  const { period: periodQuery } = await searchParams;
  const periods = await getHousekeepingPeriods(tenantId);
  const period =
    periodQuery && isMonthPeriod(periodQuery)
      ? periodQuery
      : (periods[0] ?? currentMonth());

  const [branches, readings, thresholds] = await Promise.all([
    getHousekeepingBranches(tenantId),
    getHousekeepingReadings(tenantId, period),
    getHousekeepingThresholdTable(tenantId),
  ]);
  const summary = summariseHousekeeping(period, branches, readings, thresholds);
  const reported = summary.rows.length - summary.branchesByRag.NONE;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[27px]">Housekeeping health</h1>
        <p className={`text-[13px] ${mutedText}`}>
          {monthPeriodLabel(period)} · {reported} of {branches.length} branches
          reported · reconciliation, suspense and sundry ageing, clearing,
          registers, dormant accounts and KYC
        </p>
      </div>
      <RiskMisSubnav
        current="housekeeping"
        visible={visibleRiskMisSections(session.user.roles)}
      />

      <form
        method="get"
        className="flex flex-wrap items-center gap-3 text-[13px]"
      >
        <label htmlFor="hk-period">Month</label>
        <input
          id="hk-period"
          type="month"
          name="period"
          defaultValue={period}
          className={inputClass}
        />
        <button type="submit" className={buttonClass}>
          Show
        </button>
        {periods.slice(0, 6).map((p) => (
          <Link
            key={p}
            href={`/risk-mis/housekeeping?period=${p}`}
            aria-current={p === period ? "page" : undefined}
            className={p === period ? "font-semibold" : linkClass}
          >
            {monthPeriodLabel(p)}
          </Link>
        ))}
      </form>

      <dl className="flex flex-wrap gap-8 text-[13px] tabular-nums">
        <div>
          <dt className={mutedText}>Red</dt>
          <dd className="text-[22px] text-[color:hsl(var(--destructive))]">
            {summary.branchesByRag.RED}
          </dd>
        </div>
        <div>
          <dt className={mutedText}>Amber</dt>
          <dd className="text-[22px] text-[color:hsl(var(--warning))]">
            {summary.branchesByRag.AMBER}
          </dd>
        </div>
        <div>
          <dt className={mutedText}>Green</dt>
          <dd className="text-[22px] text-[color:hsl(var(--success))]">
            {summary.branchesByRag.GREEN}
          </dd>
        </div>
        <div>
          <dt className={mutedText}>Not reported</dt>
          <dd className="text-[22px]">{summary.branchesByRag.NONE}</dd>
        </div>
        <div>
          <dt className={mutedText}>Health</dt>
          <dd className="text-[22px]">
            {summary.healthPercent == null ? "—" : `${summary.healthPercent}%`}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="hk-register" className="space-y-1">
        <h2 id="hk-register" className="text-[16px] font-semibold">
          Branch register
        </h2>
        <p className={`text-[12.5px] ${mutedText}`}>
          Worst first. Each cell shows the status and the recorded count, amount
          and oldest age. “Escalated” means the oldest entry is past the red age
          line.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr>
                <th className={thClass}>Branch</th>
                <th className={thClass}>Overall</th>
                {HOUSEKEEPING_METRICS.map((m) => (
                  <th key={m.type} className={thClass}>
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr key={row.branch.id} className={trClass}>
                  <td className="py-2 pr-3 align-top whitespace-nowrap">
                    {row.branch.code} {row.branch.name}
                  </td>
                  <td className="py-2 pr-3 align-top">
                    <RagWord rag={row.rag} />
                    {row.escalations.length > 0 && (
                      <div className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--destructive))] uppercase">
                        Escalated
                      </div>
                    )}
                  </td>
                  {HOUSEKEEPING_METRICS.map((m) => {
                    const cell = row.cells[m.type];
                    return (
                      <td key={m.type} className="py-2 pr-3 align-top">
                        {cell ? (
                          <>
                            <RagWord rag={cell.rag} />
                            <div className={`text-[12.5px] ${mutedText}`}>
                              {measureText(cell)}
                            </div>
                          </>
                        ) : (
                          <span className={mutedText}>—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {summary.rows.length === 0 && (
                <tr>
                  <td colSpan={12} className={`py-4 ${mutedText}`}>
                    No branches recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <HousekeepingRagChart
        data={summary.totals.map((t) => ({
          metric: getMetricDefinition(t.metricType).label,
          red: t.red,
          amber: t.amber,
          green: t.green,
        }))}
      />

      {canManage && (
        <div className="border-t border-[color:hsl(var(--foreground))] pt-4">
          <HousekeepingManagePanel
            period={period}
            branches={branches}
            readings={readings.map((r) => ({
              branchId: r.branchId,
              metricType: r.metricType,
              count: r.count,
              amount: r.amount,
              ageDays: r.ageDays,
              remarks: r.remarks,
            }))}
          />
        </div>
      )}

      <section
        aria-labelledby="hk-thresholds"
        className="space-y-2 border-t border-[color:hsl(var(--foreground))] pt-4"
      >
        <h2 id="hk-thresholds" className="text-[16px] font-semibold">
          Thresholds
        </h2>
        <p className={`text-[12.5px] ${mutedText}`}>
          A value at or above “amber from” is amber; at or above “red from” is
          red. Defaults are starting points; set the bank’s own where its policy
          differs.
        </p>
        <HousekeepingThresholds thresholds={thresholds} canManage={canManage} />
      </section>
    </div>
  );
}
