import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  listReconciliations,
  listRegisterPeriods,
} from "@/data-access/treasury";
import {
  describeRegisterPeriod,
  registerPeriodOf,
} from "@/lib/treasury-engine";
import { ReconciliationForm } from "@/components/treasury/reconciliation-form";
import { StateWord } from "@/components/treasury/state-word";
import { formatDay, formatStamp, isoDay } from "@/components/treasury/format";
import {
  EMPTY,
  LINK,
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

export default async function TreasuryReconciliationPage() {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "treasury:manage");

  const [recons, periods] = await Promise.all([
    listReconciliations(tenantId),
    listRegisterPeriods(tenantId),
  ]);
  const today = new Date();

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>SGL / CSGL reconciliation</h1>
        <p className={PAGE_LEDE}>
          Government securities in the register against the RBI SGL or custodian
          CSGL statement.
        </p>
      </div>

      {canManage && (
        <section className="space-y-3">
          <h2 className={SECTION_TITLE}>Upload a statement</h2>
          <ReconciliationForm
            defaultPeriod={periods[0] ?? registerPeriodOf(today)}
            defaultDate={isoDay(today)}
          />
        </section>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Reconciliations</h2>
        {recons.length === 0 ? (
          <p className={EMPTY}>No reconciliation has been run yet.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Period</th>
                <th className={TH}>Statement</th>
                <th className={TH}>Statement date</th>
                <th className={TH_NUM}>Matched</th>
                <th className={TH_NUM}>Difference</th>
                <th className={TH_NUM}>Register only</th>
                <th className={TH_NUM}>Statement only</th>
                <th className={TH}>Result</th>
                <th className={TH}>Run on</th>
              </tr>
            </thead>
            <tbody>
              {recons.map((r) => {
                const exceptions =
                  r.differenceCount +
                  r.registerOnlyCount +
                  r.statementOnlyCount;
                return (
                  <tr key={r.id}>
                    <td className={TD}>
                      <Link
                        href={`/treasury/reconciliation/${r.id}`}
                        className={LINK}
                      >
                        {describeRegisterPeriod(r.period)}
                      </Link>
                    </td>
                    <td className={TD}>
                      {r.source} · {r.statementFileName}
                    </td>
                    <td className={TD}>{formatDay(r.statementDate)}</td>
                    <td className={TD_NUM}>{r.matchedCount}</td>
                    <td className={TD_NUM}>{r.differenceCount}</td>
                    <td className={TD_NUM}>{r.registerOnlyCount}</td>
                    <td className={TD_NUM}>{r.statementOnlyCount}</td>
                    <td className={TD}>
                      {exceptions === 0 ? (
                        <StateWord tone="ok">Agreed</StateWord>
                      ) : (
                        <StateWord tone="breach">
                          {exceptions} unmatched
                        </StateWord>
                      )}
                    </td>
                    <td className={TD}>{formatStamp(r.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
