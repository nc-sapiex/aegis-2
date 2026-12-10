import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { getIracParameterState } from "@/data-access/irac";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { DefaultParametersNotice } from "@/components/irac/default-parameters-notice";
import { IracParametersForm } from "@/components/irac/parameters-form";
import { PARAMETER_FIELDS, getParam } from "@/components/irac/parameter-fields";
import { formatIstTimestamp } from "@/components/irac/format";
import {
  LINK,
  MUTED,
  SECTION_TITLE,
  TABLE,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/irac/styles";

export default async function IracParametersPage() {
  const session = await requirePermission("irac:read");
  await requireFeature(MODULE_FLAGS.irac);
  const canPublish =
    hasPermission(session.user.roles, "irac:run") &&
    hasPermission(session.user.roles, "admin:manage_settings");
  const { current, versions } = await getIracParameterState(
    session.user.tenantId,
  );

  return (
    <div className="space-y-8">
      <div>
        <p className={`text-[12.5px] ${MUTED}`}>
          <Link href="/irac" className={LINK}>
            IRAC &amp; provisioning
          </Link>
        </p>
        <h1 className="text-[27px]">IRAC parameters</h1>
        <p className={`text-[13px] ${MUTED}`}>
          Version {current.version}
          {current.publishedAt &&
            `, published ${formatIstTimestamp(new Date(current.publishedAt))}`}
          . Every version is kept; each run records the version it used.
        </p>
      </div>

      {current.isDefault && <DefaultParametersNotice />}

      <section className="space-y-3" aria-labelledby="current">
        <h2 id="current" className={SECTION_TITLE}>
          {canPublish ? "Edit and publish" : "Current values"}
        </h2>
        {canPublish ? (
          <IracParametersForm
            initial={current.parameters}
            nextVersion={(versions.at(-1)?.version ?? 0) + 1}
          />
        ) : (
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>Parameter</th>
                <th className={TH_NUM}>Value</th>
              </tr>
            </thead>
            <tbody>
              {PARAMETER_FIELDS.map((f) => (
                <tr key={f.path.join(".")}>
                  <td className={TD}>
                    <span className={MUTED}>{f.group}: </span>
                    {f.label}
                  </td>
                  <td className={TD_NUM}>
                    {f.unit === "₹" ? "₹" : ""}
                    {getParam(current.parameters, f.path)}
                    {f.unit !== "₹" ? ` ${f.unit}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="history">
        <h2 id="history" className={SECTION_TITLE}>
          Version history
        </h2>
        {versions.length === 0 ? (
          <p className={`text-[13px] ${MUTED}`}>
            No version published. Runs use version 0, the shipped defaults.
          </p>
        ) : (
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH_NUM}>Version</th>
                <th className={TH}>Published</th>
                <th className={TH}>Confirmed against</th>
              </tr>
            </thead>
            <tbody>
              {[...versions].reverse().map((v) => (
                <tr key={v.version}>
                  <td className={TD_NUM}>{v.version}</td>
                  <td className={TD}>
                    {formatIstTimestamp(new Date(v.publishedAt))}
                  </td>
                  <td className={TD}>{v.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
