import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { getRiskMisView } from "@/data-access/risk-mis";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  parseQuarterParam,
  quarterFromOrdinal,
  quarterOrdinal,
  quarterLabel,
  quarterOfDate,
  quarterParam,
} from "@/lib/risk-mis-engine";
import { RiskMisSubnav } from "@/components/risk-mis/risk-mis-subnav";
import { visibleRiskMisSections } from "@/components/risk-mis/visible-sections";
import { linkClass, mutedText } from "@/components/risk-mis/rag-word";
import { RegulatoryInputsForm } from "@/components/risk-mis/regulatory-inputs-form";

export default async function RiskMisInputsPage({
  searchParams,
}: {
  searchParams: Promise<{ quarter?: string }>;
}) {
  const session = await requirePermission("risk_mis:manage");
  await requireFeature(MODULE_FLAGS.riskMis);
  const { quarter: q } = await searchParams;
  const quarter = parseQuarterParam(q) ?? quarterOfDate(new Date());
  const view = await getRiskMisView(session.user.tenantId, quarter);
  const prev = quarterFromOrdinal(quarterOrdinal(quarter) - 1);
  const next = quarterFromOrdinal(quarterOrdinal(quarter) + 1);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-[27px]">Quarterly risk figures</h1>
        <p className={`text-[13px] ${mutedText}`}>
          {view.bankName} · {quarterLabel(quarter)} · entered where no source
          system feed exists
        </p>
      </div>
      <RiskMisSubnav
        current="dashboards"
        visible={visibleRiskMisSections(session.user.roles)}
      />
      <div className="flex flex-wrap gap-4 text-[13px]">
        <Link
          href={`/risk-mis/dashboards/inputs?quarter=${quarterParam(prev)}`}
          className={linkClass}
        >
          Previous: {quarterLabel(prev)}
        </Link>
        <Link
          href={`/risk-mis/dashboards/inputs?quarter=${quarterParam(next)}`}
          className={linkClass}
        >
          Next: {quarterLabel(next)}
        </Link>
        <Link
          href={`/risk-mis/dashboards?quarter=${quarterParam(quarter)}`}
          className={linkClass}
        >
          Back to the {quarterLabel(quarter)} dashboards
        </Link>
      </div>
      <RegulatoryInputsForm
        key={quarterParam(quarter)}
        quarter={quarterParam(quarter)}
        quarterText={quarterLabel(quarter)}
        values={view.values}
        remarks={view.remarks}
      />
    </div>
  );
}
