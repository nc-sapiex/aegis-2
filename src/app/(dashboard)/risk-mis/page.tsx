import Link from "next/link";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getRegulatoryMetricQuarters,
  getRiskMisView,
} from "@/data-access/risk-mis";
import {
  getHousekeepingPeriods,
  getHousekeepingSummary,
} from "@/data-access/housekeeping";
import { getInspectionPackReadiness } from "@/data-access/inspection-pack";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { monthPeriodLabel } from "@/lib/housekeeping-engine";
import { quarterLabel } from "@/lib/risk-mis-engine";
import { RiskMisSubnav } from "@/components/risk-mis/risk-mis-subnav";
import { visibleRiskMisSections } from "@/components/risk-mis/visible-sections";
import {
  RagWord,
  linkClass,
  mutedText,
  thClass,
  trClass,
} from "@/components/risk-mis/rag-word";

export default async function RiskMisOverviewPage() {
  const session = await requireAnyPermission([
    "risk_mis:read",
    "housekeeping:read",
    "report:generate",
  ]);
  await requireFeature(MODULE_FLAGS.riskMis);
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;
  const canMis = hasPermission(roles, "risk_mis:read");
  const canHk = hasPermission(roles, "housekeeping:read");
  const canPack = hasPermission(roles, "report:generate");

  const [mis, hk, pack] = await Promise.all([
    canMis
      ? getRegulatoryMetricQuarters(tenantId).then((qs) =>
          qs[0] ? getRiskMisView(tenantId, qs[0]) : null,
        )
      : null,
    canHk
      ? getHousekeepingPeriods(tenantId).then((ps) =>
          ps[0] ? getHousekeepingSummary(tenantId, ps[0]) : null,
        )
      : null,
    canPack ? getInspectionPackReadiness(tenantId) : null,
  ]);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-[27px]">Risk MIS</h1>
        <p className={`text-[13px] ${mutedText}`}>
          Risk dashboards for the RMC and the Board, branch housekeeping health,
          and the RBI inspection support pack.
        </p>
      </div>
      <RiskMisSubnav
        current="overview"
        visible={visibleRiskMisSections(roles)}
      />

      {canMis && (
        <section aria-labelledby="ov-mis" className="space-y-1">
          <h2 id="ov-mis" className="text-[16px] font-semibold">
            RMC/Board risk MIS
          </h2>
          {mis ? (
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead>
                <tr>
                  <th className={thClass}>
                    Dashboard, {quarterLabel(mis.quarter)}
                  </th>
                  <th className={`${thClass} text-right`}>Breaches</th>
                  <th className={thClass}>Status</th>
                </tr>
              </thead>
              <tbody>
                {mis.dashboards.map((d) => (
                  <tr key={d.id} className={trClass}>
                    <td className="py-2 pr-3">{d.title}</td>
                    <td className="py-2 pr-3 text-right">{d.breaches}</td>
                    <td className="py-2">
                      <RagWord rag={d.rag} empty="No limit checked" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={`text-[13px] ${mutedText}`}>
              No quarterly figures entered yet.
            </p>
          )}
          <Link
            href="/risk-mis/dashboards"
            className={`text-[13px] ${linkClass}`}
          >
            Open the dashboards
          </Link>
        </section>
      )}

      {canHk && (
        <section aria-labelledby="ov-hk" className="space-y-1">
          <h2 id="ov-hk" className="text-[16px] font-semibold">
            Housekeeping health
          </h2>
          {hk ? (
            <p className="text-[13px] tabular-nums">
              {monthPeriodLabel(hk.period)}: {hk.branchesByRag.RED} red,{" "}
              {hk.branchesByRag.AMBER} amber, {hk.branchesByRag.GREEN} green,{" "}
              {hk.branchesByRag.NONE} not reported
              {hk.healthPercent != null &&
                ` · ${hk.healthPercent}% of reporting branches green`}
              .
            </p>
          ) : (
            <p className={`text-[13px] ${mutedText}`}>
              No housekeeping readings recorded yet.
            </p>
          )}
          <Link
            href="/risk-mis/housekeeping"
            className={`text-[13px] ${linkClass}`}
          >
            Open housekeeping
          </Link>
        </section>
      )}

      {canPack && pack && (
        <section aria-labelledby="ov-pack" className="space-y-1">
          <h2 id="ov-pack" className="text-[16px] font-semibold">
            RBI inspection support pack
          </h2>
          <p className="text-[13px]">
            {pack.filter((p) => p.ready).length} of {pack.length} components
            have a data source.
          </p>
          <Link
            href="/risk-mis/inspection-pack"
            className={`text-[13px] ${linkClass}`}
          >
            Generate the pack
          </Link>
        </section>
      )}
    </div>
  );
}
