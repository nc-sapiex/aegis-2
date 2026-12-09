import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getTreasuryLimits, listBalanceFigures } from "@/data-access/treasury";
import {
  BalanceFigureForm,
  LimitsForm,
} from "@/components/treasury/limits-panels";
import { StateWord } from "@/components/treasury/state-word";
import { formatAmount, formatDay, isoDay } from "@/components/treasury/format";
import {
  EMPTY,
  PAGE_LEDE,
  PAGE_TITLE,
  SECTION_TITLE,
  TABLE,
  TABLE_HEAD,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/treasury/styles";

export default async function TreasuryLimitsPage() {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "treasury:manage");
  const [{ limits, configured }, figures] = await Promise.all([
    getTreasuryLimits(tenantId),
    listBalanceFigures(tenantId),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Treasury limits</h1>
        <p className={PAGE_LEDE}>
          Every limit is this bank&apos;s parameter. Confirm each figure against
          current RBI guidelines and the Board-approved investment policy before
          relying on a breach flag.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className={SECTION_TITLE}>
          Limits{" "}
          {configured ? (
            <StateWord tone="ok">Set by the bank</StateWord>
          ) : (
            <StateWord tone="warning">Defaults, not yet confirmed</StateWord>
          )}
        </h2>
        <LimitsForm limits={limits} canManage={canManage} />
      </section>

      <section className="space-y-3">
        <h2 className={SECTION_TITLE}>Balance-sheet bases</h2>
        <p className={PAGE_LEDE}>
          Limits are measured against the latest figures on or before the date
          checked. The non-SLR cap uses total deposits.
        </p>
        {canManage && <BalanceFigureForm today={isoDay(new Date())} />}
        {figures.length === 0 ? (
          <p className={EMPTY}>No figures recorded.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>As at</th>
                <th className={TH_NUM}>Total deposits</th>
                <th className={TH_NUM}>Net worth</th>
                <th className={TH}>Source</th>
              </tr>
            </thead>
            <tbody>
              {figures.map((f) => (
                <tr key={f.id}>
                  <td className={TD}>{formatDay(f.asOfDate)}</td>
                  <td className={TD_NUM}>{formatAmount(f.totalDeposits)}</td>
                  <td className={TD_NUM}>{formatAmount(f.netWorth)}</td>
                  <td className={TD}>{f.source ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
