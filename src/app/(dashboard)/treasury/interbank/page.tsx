import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  balanceBaseAsOf,
  getTreasuryLimits,
  listBalanceFigures,
  listBreachNotes,
  listCounterparties,
  listExposureDates,
  listExposuresAsOf,
} from "@/data-access/treasury";
import {
  evaluateInterbankExposure,
  type InterbankBreachKind,
  type LimitBasis,
} from "@/lib/treasury-engine";
import {
  CounterpartyForm,
  DeleteExposureButton,
  ExposureForm,
  ToggleDirectionsButton,
} from "@/components/treasury/interbank-panels";
import {
  BANK_TYPE_LABELS,
  EXPOSURE_TYPE_LABELS,
} from "@/components/treasury/labels";
import { BreachReasonForm } from "@/components/treasury/broker-panels";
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

const BASIS_LABEL: Record<LimitBasis, string> = {
  TOTAL_DEPOSITS: "of total deposits",
  NET_WORTH: "of net worth",
};

const BREACH_LABEL: Record<InterbankBreachKind, string> = {
  SINGLE_BANK: "Single-bank limit exceeded",
  AGGREGATE: "Aggregate inter-bank limit exceeded",
  UCB_TO_UCB: "UCB-to-UCB limit exceeded",
  WEAK_BANK_PROVISION: "Provision short on a bank under RBI directions",
};

export default async function TreasuryInterbankPage({
  searchParams,
}: {
  searchParams: Promise<{ asOf?: string }>;
}) {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "treasury:manage");

  const [dates, banks, figures, { limits }, notes] = await Promise.all([
    listExposureDates(tenantId),
    listCounterparties(tenantId),
    listBalanceFigures(tenantId),
    getTreasuryLimits(tenantId),
    listBreachNotes(tenantId, "INTERBANK"),
  ]);
  const requested = (await searchParams).asOf;
  const requestedDate =
    requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)
      ? new Date(`${requested}T00:00:00.000Z`)
      : null;
  const asOf =
    requestedDate && !Number.isNaN(requestedDate.getTime())
      ? requestedDate
      : (dates[0] ?? new Date(`${isoDay(new Date())}T00:00:00.000Z`));
  const asOfKey = isoDay(asOf);

  const exposures = await listExposuresAsOf(tenantId, asOf);
  const base = balanceBaseAsOf(figures, asOf);
  const result = evaluateInterbankExposure(exposures, base, limits);
  const notesFor = (key: string) =>
    notes.filter((n) => n.subjectKey === key && n.period === asOfKey);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Inter-bank exposure</h1>
        <p className={PAGE_LEDE}>
          As at {formatDay(asOf)} · total{" "}
          {formatAmount(result.aggregate.exposure)} across {result.rows.length}{" "}
          bank(s) ·{" "}
          {base.asOfDate
            ? `bases from ${formatDay(base.asOfDate)}: deposits ${formatAmount(base.totalDeposits ?? 0)}, net worth ${formatAmount(base.netWorth ?? 0)}`
            : "no balance-sheet figures recorded on or before this date"}
        </p>
      </div>

      {dates.length > 0 && (
        <p className="flex flex-wrap gap-x-4 text-[13px]">
          <span className={MUTED}>Positions:</span>
          {dates.map((d) => (
            <Link
              key={isoDay(d)}
              href={`/treasury/interbank?asOf=${isoDay(d)}`}
              aria-current={isoDay(d) === asOfKey ? "page" : undefined}
              className={isoDay(d) === asOfKey ? "font-semibold" : LINK}
            >
              {formatDay(d)}
            </Link>
          ))}
        </p>
      )}

      {result.missingBasis.length > 0 && (
        <p className="text-[13px] text-[color:hsl(var(--warning))]">
          Some limits cannot be checked until total deposits and net worth are
          recorded.{" "}
          <Link href="/treasury/limits" className={LINK}>
            Record balance-sheet figures
          </Link>
        </p>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Limits</h2>
        <table className={TABLE}>
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Limit</th>
              <th className={TH}>Parameter</th>
              <th className={TH_NUM}>Limit amount</th>
              <th className={TH_NUM}>Exposure</th>
              <th className={TH}>Result</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={TD}>Single bank (largest)</td>
              <td className={TD}>
                {limits.singleBankPct}% {BASIS_LABEL[limits.singleBankBasis]}
              </td>
              <td className={TD_NUM}>
                {result.rows[0]?.singleLimit == null
                  ? "—"
                  : formatAmount(result.rows[0].singleLimit)}
              </td>
              <td className={TD_NUM}>
                {formatAmount(result.rows[0]?.exposure ?? 0)}
              </td>
              <td className={TD}>
                {result.rows.some((r) => r.overSingleLimit) ? (
                  <StateWord tone="breach">Breached</StateWord>
                ) : result.missingBasis.includes("SINGLE_BANK") ? (
                  <StateWord tone="muted">No basis</StateWord>
                ) : (
                  <StateWord tone="ok">Within limit</StateWord>
                )}
              </td>
            </tr>
            <tr>
              <td className={TD}>Aggregate inter-bank</td>
              <td className={TD}>
                {limits.aggregateInterbankPct}%{" "}
                {BASIS_LABEL[limits.aggregateInterbankBasis]}
              </td>
              <td className={TD_NUM}>
                {result.aggregate.limit === null
                  ? "—"
                  : formatAmount(result.aggregate.limit)}
              </td>
              <td className={TD_NUM}>
                {formatAmount(result.aggregate.exposure)}
              </td>
              <td className={TD}>
                {result.aggregate.breached ? (
                  <StateWord tone="breach">Breached</StateWord>
                ) : result.aggregate.limit === null ? (
                  <StateWord tone="muted">No basis</StateWord>
                ) : (
                  <StateWord tone="ok">Within limit</StateWord>
                )}
              </td>
            </tr>
            <tr>
              <td className={TD}>UCB-to-UCB</td>
              <td className={TD}>
                {limits.ucbToUcbPct}% {BASIS_LABEL[limits.ucbToUcbBasis]}
              </td>
              <td className={TD_NUM}>
                {result.ucbToUcb.limit === null
                  ? "—"
                  : formatAmount(result.ucbToUcb.limit)}
              </td>
              <td className={TD_NUM}>
                {formatAmount(result.ucbToUcb.exposure)}
              </td>
              <td className={TD}>
                {result.ucbToUcb.breached ? (
                  <StateWord tone="breach">Breached</StateWord>
                ) : result.ucbToUcb.limit === null ? (
                  <StateWord tone="muted">No basis</StateWord>
                ) : (
                  <StateWord tone="ok">Within limit</StateWord>
                )}
              </td>
            </tr>
            <tr>
              <td className={TD}>Banks under RBI directions</td>
              <td className={TD}>
                {limits.weakBankProvisionPct}% provision on exposure
              </td>
              <td className={TD_NUM}>—</td>
              <td className={TD_NUM}>
                {formatAmount(result.weakBankExposure)}
              </td>
              <td className={TD}>
                {result.rows.some((r) => r.provisionShortfall > 0) ? (
                  <StateWord tone="breach">Provision short</StateWord>
                ) : result.weakBankExposure > 0 ? (
                  <StateWord tone="warning">Exposed, provided</StateWord>
                ) : (
                  <StateWord tone="ok">None</StateWord>
                )}
              </td>
            </tr>
          </tbody>
        </table>
        <p className={`text-[12.5px] ${MUTED}`}>
          Limits are the bank&apos;s parameters.{" "}
          <Link href="/treasury/limits" className={LINK}>
            Review them
          </Link>{" "}
          against current RBI guidelines.
        </p>
      </section>

      {result.breaches.length > 0 && (
        <section className="space-y-2">
          <h2 className={SECTION_TITLE}>Breaches for ACB</h2>
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Breach</th>
                <th className={TH}>Subject</th>
                <th className={TH_NUM}>Amount</th>
                <th className={TH_NUM}>Limit</th>
                <th className={TH}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {result.breaches.map((b) => {
                const key = `${b.kind}:${b.subject}`;
                return (
                  <tr key={key}>
                    <td className={TD}>
                      <StateWord tone="breach">
                        {BREACH_LABEL[b.kind]}
                      </StateWord>
                    </td>
                    <td className={TD}>{b.subject}</td>
                    <td className={TD_NUM}>{formatAmount(b.amount)}</td>
                    <td className={TD_NUM}>{formatAmount(b.limit)}</td>
                    <td className={TD}>
                      {notesFor(key).map((n) => (
                        <p key={n.id} className="text-[12.5px]">
                          {n.reason}
                        </p>
                      ))}
                      {canManage && (
                        <BreachReasonForm
                          area="INTERBANK"
                          subjectKey={key}
                          period={asOfKey}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Exposure by bank</h2>
        {result.rows.length === 0 ? (
          <p className={EMPTY}>No exposure recorded as at {formatDay(asOf)}.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Bank</th>
                <th className={TH}>Type</th>
                <th className={TH_NUM}>Exposure</th>
                <th className={TH_NUM}>% of basis</th>
                <th className={TH_NUM}>Provision held</th>
                <th className={TH_NUM}>Provision short</th>
                <th className={TH}>Result</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.counterpartyId}>
                  <td className={TD}>
                    {r.counterpartyName}
                    {r.underRbiDirections && (
                      <span className="ml-2">
                        <StateWord tone="warning">RBI directions</StateWord>
                      </span>
                    )}
                  </td>
                  <td className={TD}>
                    {BANK_TYPE_LABELS[
                      r.bankType as keyof typeof BANK_TYPE_LABELS
                    ] ?? r.bankType}
                  </td>
                  <td className={TD_NUM}>{formatAmount(r.exposure)}</td>
                  <td className={TD_NUM}>{formatPct(r.pctOfBasis)}</td>
                  <td className={TD_NUM}>{formatAmount(r.provisionHeld)}</td>
                  <td className={TD_NUM}>
                    {r.provisionShortfall > 0
                      ? formatAmount(r.provisionShortfall)
                      : "—"}
                  </td>
                  <td className={TD}>
                    {r.overSingleLimit ? (
                      <StateWord tone="breach">
                        Over single-bank limit
                      </StateWord>
                    ) : (
                      <StateWord tone="ok">Within limit</StateWord>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {canManage && (
        <section className="space-y-3">
          <h2 className={SECTION_TITLE}>Record exposure</h2>
          <ExposureForm banks={banks} defaultDate={asOfKey} />
        </section>
      )}

      {exposures.length > 0 && (
        <section className="space-y-2">
          <h2 className={SECTION_TITLE}>
            Exposure lines as at {formatDay(asOf)}
          </h2>
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Bank</th>
                <th className={TH}>Instrument</th>
                <th className={TH_NUM}>Amount</th>
                <th className={TH_NUM}>Provision held</th>
                {canManage && (
                  <th className={TH}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {exposures.map((e) => (
                <tr key={e.id}>
                  <td className={TD}>{e.counterpartyName}</td>
                  <td className={TD}>
                    {EXPOSURE_TYPE_LABELS[
                      e.exposureType as keyof typeof EXPOSURE_TYPE_LABELS
                    ] ?? e.exposureType}
                  </td>
                  <td className={TD_NUM}>{formatAmount(e.amount)}</td>
                  <td className={TD_NUM}>{formatAmount(e.provisionHeld)}</td>
                  {canManage && (
                    <td className={TD}>
                      <DeleteExposureButton id={e.id} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="space-y-3">
        <h2 className={SECTION_TITLE}>Counterparty banks</h2>
        {canManage && <CounterpartyForm />}
        {banks.length === 0 ? (
          <p className={EMPTY}>No counterparty bank recorded.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Bank</th>
                <th className={TH}>Type</th>
                <th className={TH}>RBI directions</th>
                {canManage && (
                  <th className={TH}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {banks.map((b) => (
                <tr key={b.id}>
                  <td className={TD}>{b.name}</td>
                  <td className={TD}>
                    {BANK_TYPE_LABELS[
                      b.bankType as keyof typeof BANK_TYPE_LABELS
                    ] ?? b.bankType}
                  </td>
                  <td className={TD}>
                    {b.underRbiDirections ? (
                      <StateWord tone="warning">Under directions</StateWord>
                    ) : (
                      <span className={MUTED}>No</span>
                    )}
                  </td>
                  {canManage && (
                    <td className={TD}>
                      <ToggleDirectionsButton bank={b} />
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
