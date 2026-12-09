import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { getInspectionPackReadiness } from "@/data-access/inspection-pack";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { quarterOfDate } from "@/lib/risk-mis-engine";
import { RiskMisSubnav } from "@/components/risk-mis/risk-mis-subnav";
import { visibleRiskMisSections } from "@/components/risk-mis/visible-sections";
import {
  buttonClass,
  inputClass,
  linkClass,
  mutedText,
  primaryButtonClass,
  thClass,
  trClass,
} from "@/components/risk-mis/rag-word";

function fyLabel(fy: number) {
  return `${fy}-${String(fy + 1).slice(2)}`;
}

export default async function InspectionPackPage({
  searchParams,
}: {
  searchParams: Promise<{ fy?: string }>;
}) {
  const session = await requirePermission("report:generate");
  await requireFeature(MODULE_FLAGS.riskMis);
  const current = quarterOfDate(new Date()).fiscalYear;
  const { fy: fyQuery } = await searchParams;
  const parsed = Number(fyQuery);
  const fy =
    Number.isInteger(parsed) && parsed >= current - 5 && parsed <= current
      ? parsed
      : current;
  const readiness = await getInspectionPackReadiness(session.user.tenantId);
  const ready = readiness.filter((r) => r.ready).length;
  const href = (format: string) =>
    `/api/risk-mis/inspection-pack?fy=${fy}&format=${format}`;
  const years = Array.from({ length: 6 }, (_, i) => current - i);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-[27px]">RBI inspection support pack</h1>
        <p className={`text-[13px] ${mutedText}`}>
          Nine components for the RBI inspection team, assembled from what is
          already recorded in AEGIS. {ready} of {readiness.length} components
          have a data source.
        </p>
      </div>
      <RiskMisSubnav
        current="inspection-pack"
        visible={visibleRiskMisSections(session.user.roles)}
      />

      <form method="get" className="flex items-center gap-3 text-[13px]">
        <label htmlFor="pack-fy">Fiscal year</label>
        <select
          id="pack-fy"
          name="fy"
          defaultValue={String(fy)}
          className={inputClass}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              FY {fyLabel(y)}
            </option>
          ))}
        </select>
        <button type="submit" className={buttonClass}>
          Change
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-4 text-[13px]">
        <a
          href={href("zip")}
          download
          className={primaryButtonClass}
          data-testid="download-inspection-pack"
        >
          Download pack for FY {fyLabel(fy)} (PDF + Excel)
        </a>
        <a href={href("pdf")} download className={linkClass}>
          PDF only
        </a>
        <a href={href("xlsx")} download className={linkClass}>
          Excel only
        </a>
      </div>

      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={`${thClass} w-8`}>#</th>
            <th className={thClass}>Component</th>
            <th className={thClass}>Source</th>
            <th className={thClass}>Status</th>
          </tr>
        </thead>
        <tbody>
          {readiness.map((r) => (
            <tr key={r.order} className={trClass}>
              <td className="py-2 pr-3 align-top tabular-nums">{r.order}</td>
              <td className="py-2 pr-3 align-top">
                {r.title}
                <div className={`text-[12.5px] ${mutedText}`}>{r.content}</div>
              </td>
              <td className={`py-2 pr-3 align-top ${mutedText}`}>
                {r.moduleName}
              </td>
              <td className="py-2 align-top">
                {r.ready ? (
                  <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--success))] uppercase">
                    Data source enabled
                  </span>
                ) : (
                  <>
                    <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
                      Data source not enabled
                    </span>
                    <div className={`text-[12.5px] ${mutedText}`}>
                      {r.reason}
                    </div>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`text-[12.5px] ${mutedText}`}>
        Components without a data source still appear in the pack, marked “Data
        source not enabled”, so the inspection team sees every section the SDD
        lists.
      </p>
    </div>
  );
}
