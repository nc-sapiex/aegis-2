import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  balanceBaseAsOf,
  getInvestmentRegister,
  getTreasuryLimits,
  listApprovedBrokers,
  listBalanceFigures,
  listCertifications,
  listDealsBetween,
  listExposureDates,
  listExposuresAsOf,
  listReconciliations,
  listRegisterPeriods,
} from "@/data-access/treasury";
import {
  describeRegisterPeriod,
  evaluateBrokerShares,
  evaluateHtmCeiling,
  evaluateInterbankExposure,
  evaluateNonSlrCap,
  financialYearOf,
} from "@/lib/treasury-engine";
import { StateWord, type StateTone } from "@/components/treasury/state-word";
import { CertificationState } from "@/components/treasury/certification-state";
import {
  formatAmount,
  formatDay,
  formatPct,
} from "@/components/treasury/format";
import {
  LINK,
  PAGE_LEDE,
  PAGE_TITLE,
  SECTION_TITLE,
  TABLE,
  TABLE_HEAD,
  TD,
  TH,
} from "@/components/treasury/styles";

type ControlRow = {
  control: string;
  href: string;
  position: string;
  limit: string;
  state: { tone: StateTone; word: string };
};

const OK = { tone: "ok" as const, word: "Within limit" };
const BREACH = { tone: "breach" as const, word: "Breached" };
const NO_DATA = { tone: "muted" as const, word: "No data" };

export default async function TreasuryOverviewPage() {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const today = new Date();
  const fy = financialYearOf(today);

  const [
    { limits, configured },
    periods,
    figures,
    brokers,
    deals,
    exposureDates,
    recons,
    certs,
  ] = await Promise.all([
    getTreasuryLimits(tenantId),
    listRegisterPeriods(tenantId),
    listBalanceFigures(tenantId),
    listApprovedBrokers(tenantId),
    listDealsBetween(tenantId, fy.start, fy.end),
    listExposureDates(tenantId),
    listReconciliations(tenantId),
    listCertifications(tenantId),
  ]);

  const period = periods[0] ?? null;
  const holdings = period ? await getInvestmentRegister(tenantId, period) : [];
  const base = balanceBaseAsOf(figures, today);
  const nonSlr = evaluateNonSlrCap(holdings, base.totalDeposits, limits);
  const htm = evaluateHtmCeiling(holdings, limits);
  const brokerShares = evaluateBrokerShares(deals, brokers, limits);
  const exposureDate = exposureDates[0] ?? null;
  const exposures = exposureDate
    ? await listExposuresAsOf(tenantId, exposureDate)
    : [];
  const interbank = evaluateInterbankExposure(
    exposures,
    exposureDate ? balanceBaseAsOf(figures, exposureDate) : base,
    limits,
  );
  const lastRecon = (source: string) =>
    recons.find((r) => r.source === source) ?? null;
  const brokerBreaches = brokerShares.rows.filter((r) => r.breached).length;

  const rows: ControlRow[] = [
    {
      control: "Non-SLR investments",
      href: "/treasury/register",
      position: period
        ? `${formatAmount(nonSlr.nonSlrBook)} (${formatPct(nonSlr.usedPct)} of deposits)`
        : "—",
      limit: `${limits.nonSlrCapPct}% of total deposits`,
      state:
        !period || nonSlr.capAmount === null
          ? NO_DATA
          : nonSlr.breached
            ? BREACH
            : OK,
    },
    {
      control: "Non-SLR rating",
      href: "/treasury/register",
      position: period
        ? `${nonSlr.ratingExceptions.length} holding(s) below ${limits.nonSlrMinRating} or unrated`
        : "—",
      limit: `${limits.nonSlrMinRating} or better`,
      state: !period
        ? NO_DATA
        : nonSlr.ratingExceptions.length > 0
          ? { tone: "breach", word: "Exceptions" }
          : OK,
    },
    {
      control: "HTM ceiling",
      href: "/treasury/register",
      position: period
        ? `${formatAmount(htm.htmBook)} (${formatPct(htm.htmPct)} of investments)`
        : "—",
      limit: `${limits.htmCeilingPct}% of total investments`,
      state:
        !period || htm.totalBook === 0 ? NO_DATA : htm.breached ? BREACH : OK,
    },
    {
      control: `Broker share, ${fy.label}`,
      href: "/treasury/brokers",
      position: `${brokerShares.rows.length} broker(s), ${brokerBreaches} flagged`,
      limit: `${limits.brokerSharePct}% of annual volume each; approved brokers only`,
      state: deals.length === 0 ? NO_DATA : brokerBreaches > 0 ? BREACH : OK,
    },
    {
      control: "Inter-bank exposure",
      href: "/treasury/interbank",
      position: exposureDate
        ? `${formatAmount(interbank.aggregate.exposure)} as at ${formatDay(exposureDate)}`
        : "—",
      limit: "Single-bank, aggregate, UCB-to-UCB",
      state: !exposureDate
        ? NO_DATA
        : interbank.breaches.length > 0
          ? { tone: "breach", word: `${interbank.breaches.length} breach(es)` }
          : interbank.missingBasis.length > 0
            ? { tone: "muted", word: "No basis" }
            : OK,
    },
    ...(["SGL", "CSGL"] as const).map((source): ControlRow => {
      const r = lastRecon(source);
      const exceptions = r
        ? r.differenceCount + r.registerOnlyCount + r.statementOnlyCount
        : 0;
      return {
        control: `${source} reconciliation`,
        href: r
          ? `/treasury/reconciliation/${r.id}`
          : "/treasury/reconciliation",
        position: r
          ? `${describeRegisterPeriod(r.period)}, statement ${formatDay(r.statementDate)}`
          : "Not run",
        limit: "Register agrees with statement",
        state: !r
          ? NO_DATA
          : exceptions > 0
            ? { tone: "breach", word: `${exceptions} unmatched` }
            : { tone: "ok", word: "Agreed" },
      };
    }),
  ];

  const latestCert = certs[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Investment &amp; treasury</h1>
        <p className={PAGE_LEDE}>
          {period
            ? `Register ${describeRegisterPeriod(period)} · ${holdings.length} holdings`
            : "No investment register imported yet"}{" "}
          ·{" "}
          {base.asOfDate
            ? `deposits ${formatAmount(base.totalDeposits ?? 0)} as at ${formatDay(base.asOfDate)}`
            : "no balance-sheet figures recorded"}
        </p>
      </div>

      {!configured && (
        <p className="text-[13px] text-[color:hsl(var(--warning))]">
          These checks use default limits. Confirm them against current RBI
          guidelines on the{" "}
          <Link href="/treasury/limits" className={LINK}>
            Limits
          </Link>{" "}
          page.
        </p>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Controls</h2>
        <table className={TABLE}>
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Control</th>
              <th className={TH}>Position</th>
              <th className={TH}>Limit</th>
              <th className={TH}>Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.control}>
                <td className={TD}>
                  <Link href={r.href} className={LINK}>
                    {r.control}
                  </Link>
                </td>
                <td className={TD}>{r.position}</td>
                <td className={TD}>{r.limit}</td>
                <td className={TD}>
                  <StateWord tone={r.state.tone}>{r.state.word}</StateWord>
                </td>
              </tr>
            ))}
            <tr>
              <td className={TD}>
                <Link href="/treasury/certifications" className={LINK}>
                  Quarterly certification
                </Link>
              </td>
              <td className={TD}>
                {latestCert
                  ? describeRegisterPeriod(latestCert.period)
                  : "None opened"}
              </td>
              <td className={TD}>Auditor certifies, CAE reviews</td>
              <td className={TD}>
                {latestCert ? (
                  <CertificationState status={latestCert.status} />
                ) : (
                  <StateWord tone="muted">No data</StateWord>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
