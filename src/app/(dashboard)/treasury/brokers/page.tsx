import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  getTreasuryLimits,
  listApprovedBrokers,
  listBreachNotes,
  listDealsBetween,
} from "@/data-access/treasury";
import { evaluateBrokerShares, financialYearOf } from "@/lib/treasury-engine";
import {
  AddBrokerForm,
  BreachReasonForm,
  DealImport,
  ToggleBrokerButton,
} from "@/components/treasury/broker-panels";
import { StateWord } from "@/components/treasury/state-word";
import {
  formatAmount,
  formatDay,
  formatPct,
  isoDay,
} from "@/components/treasury/format";
import {
  EMPTY,
  LINK,
  MUTED,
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

export default async function TreasuryBrokersPage({
  searchParams,
}: {
  searchParams: Promise<{ fy?: string }>;
}) {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "treasury:manage");

  const today = new Date();
  const requested = Number((await searchParams).fy);
  const fy = financialYearOf(
    Number.isInteger(requested) && requested > 2000 && requested < 2100
      ? new Date(Date.UTC(requested, 3, 1))
      : today,
  );

  const [{ limits }, brokers, deals, notes] = await Promise.all([
    getTreasuryLimits(tenantId),
    listApprovedBrokers(tenantId),
    listDealsBetween(tenantId, fy.start, fy.end),
    listBreachNotes(tenantId, "BROKER"),
  ]);
  const result = evaluateBrokerShares(deals, brokers, limits);
  const notesFor = (broker: string) =>
    notes.filter((n) => n.subjectKey === broker && n.period === fy.label);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Broker intermediation</h1>
        <p className={PAGE_LEDE}>
          {fy.label} · {deals.length} deals · total volume{" "}
          {formatAmount(result.totalVolume)} · limit {limits.brokerSharePct}% of
          the year&apos;s volume per broker
        </p>
      </div>

      <p className="flex flex-wrap gap-x-4 text-[13px]">
        <Link
          href={`/treasury/brokers?fy=${fy.startYear - 1}`}
          className={LINK}
        >
          Previous year
        </Link>
        <Link
          href={`/treasury/brokers?fy=${fy.startYear + 1}`}
          className={LINK}
        >
          Next year
        </Link>
      </p>

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Share of volume by broker</h2>
        {result.rows.length === 0 ? (
          <p className={EMPTY}>No broker deals in {fy.label}.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Broker</th>
                <th className={TH_NUM}>Deals</th>
                <th className={TH_NUM}>Volume</th>
                <th className={TH_NUM}>Share</th>
                <th className={TH}>Result</th>
                <th className={TH}>Reason for ACB</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.brokerName}>
                  <td className={TD}>{r.brokerName}</td>
                  <td className={TD_NUM}>{r.dealCount}</td>
                  <td className={TD_NUM}>{formatAmount(r.volume)}</td>
                  <td className={TD_NUM}>{formatPct(r.sharePct)}</td>
                  <td className={TD}>
                    <div className="flex flex-col gap-0.5">
                      {!r.breached && (
                        <StateWord tone="ok">Within limit</StateWord>
                      )}
                      {r.overLimit && (
                        <StateWord tone="breach">Over share limit</StateWord>
                      )}
                      {r.unapprovedDeals > 0 && (
                        <StateWord tone="breach">
                          {r.unapprovedDeals} deal(s) while not approved
                        </StateWord>
                      )}
                      {r.interbankDeals > 0 && (
                        <StateWord tone="breach">
                          {r.interbankDeals} inter-bank deal(s) via broker
                        </StateWord>
                      )}
                    </div>
                  </td>
                  <td className={TD}>
                    {notesFor(r.brokerName).map((n) => (
                      <p key={n.id} className="text-[12.5px]">
                        {n.reason}
                      </p>
                    ))}
                    {r.breached && canManage && (
                      <BreachReasonForm
                        area="BROKER"
                        subjectKey={r.brokerName}
                        period={fy.label}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className={`text-[12.5px] ${MUTED}`}>
          Direct deals (no broker): {formatAmount(result.directVolume)}. They
          count toward the year&apos;s total volume.
        </p>
      </section>

      {canManage && (
        <section className="space-y-3">
          <h2 className={SECTION_TITLE}>Import deals</h2>
          <DealImport />
        </section>
      )}

      <section className="space-y-3">
        <h2 className={SECTION_TITLE}>Approved brokers</h2>
        {canManage && <AddBrokerForm today={isoDay(today)} />}
        {brokers.length === 0 ? (
          <p className={EMPTY}>No broker is on the approved list.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Broker</th>
                <th className={TH}>Registration</th>
                <th className={TH}>Approved on</th>
                <th className={TH}>Valid until</th>
                <th className={TH}>State</th>
                <th className={TH}>Remark</th>
                {canManage && (
                  <th className={TH}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {brokers.map((b) => (
                <tr key={b.id}>
                  <td className={TD}>{b.name}</td>
                  <td className={TD}>{b.registrationNo ?? "—"}</td>
                  <td className={TD}>{formatDay(b.approvedOn)}</td>
                  <td className={TD}>{formatDay(b.validUntil)}</td>
                  <td className={TD}>
                    {b.active ? (
                      <StateWord tone="ok">Approved</StateWord>
                    ) : (
                      <StateWord tone="muted">Withdrawn</StateWord>
                    )}
                  </td>
                  <td className={TD}>{b.remark ?? "—"}</td>
                  {canManage && (
                    <td className={TD}>
                      <ToggleBrokerButton broker={b} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
