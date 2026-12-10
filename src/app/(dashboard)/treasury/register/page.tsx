import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  getInvestmentRegister,
  listRegisterPeriods,
} from "@/data-access/treasury";
import {
  describeRegisterPeriod,
  isRegisterPeriod,
  registerPeriodOf,
} from "@/lib/treasury-engine";
import {
  DeleteHoldingButton,
  RegisterImport,
} from "@/components/treasury/register-panels";
import { StateWord } from "@/components/treasury/state-word";
import { formatAmount, formatDay } from "@/components/treasury/format";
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

export default async function TreasuryRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "treasury:manage");

  const periods = await listRegisterPeriods(tenantId);
  const requested = (await searchParams).period;
  const period =
    requested && isRegisterPeriod(requested)
      ? requested
      : (periods[0] ?? registerPeriodOf(new Date()));
  const rows = await getInvestmentRegister(tenantId, period);

  const totals = new Map<string, { face: number; book: number }>();
  for (const r of rows) {
    const key = `${r.securityType === "SLR" ? "SLR" : "Non-SLR"} · ${r.classification}`;
    const t = totals.get(key) ?? { face: 0, book: 0 };
    t.face += r.faceValue;
    t.book += r.bookValue;
    totals.set(key, t);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Investment register</h1>
        <p className={PAGE_LEDE}>
          {describeRegisterPeriod(period)} · {rows.length} holdings
        </p>
      </div>

      {periods.length > 0 && (
        <p className="flex flex-wrap gap-x-4 text-[13px]">
          <span className={MUTED}>Periods:</span>
          {periods.map((p) => (
            <Link
              key={p}
              href={`/treasury/register?period=${p}`}
              aria-current={p === period ? "page" : undefined}
              className={p === period ? "font-semibold" : LINK}
            >
              {p}
            </Link>
          ))}
        </p>
      )}

      {canManage && (
        <section className="space-y-3">
          <h2 className={SECTION_TITLE}>Import from CSV</h2>
          <RegisterImport defaultPeriod={period} />
        </section>
      )}

      {totals.size > 0 && (
        <section className="space-y-2">
          <h2 className={SECTION_TITLE}>By category</h2>
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Category</th>
                <th className={TH_NUM}>Face value</th>
                <th className={TH_NUM}>Book value</th>
              </tr>
            </thead>
            <tbody>
              {[...totals.entries()].sort().map(([key, t]) => (
                <tr key={key}>
                  <td className={TD}>{key}</td>
                  <td className={TD_NUM}>{formatAmount(t.face)}</td>
                  <td className={TD_NUM}>{formatAmount(t.book)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Holdings</h2>
        {rows.length === 0 ? (
          <p className={EMPTY}>
            No holdings for {describeRegisterPeriod(period)}.
            {canManage ? " Import the register above." : ""}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Security</th>
                  <th className={TH}>ISIN</th>
                  <th className={TH}>SLR</th>
                  <th className={TH}>Category</th>
                  <th className={TH}>Held in</th>
                  <th className={TH_NUM}>Face value</th>
                  <th className={TH_NUM}>Book value</th>
                  <th className={TH_NUM}>Market value</th>
                  <th className={TH}>Rating</th>
                  <th className={TH}>Maturity</th>
                  {canManage && (
                    <th className={TH}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={TD}>{r.securityName ?? "—"}</td>
                    <td className={TD}>{r.isin ?? "—"}</td>
                    <td className={TD}>
                      {r.securityType === "SLR" ? "SLR" : "Non-SLR"}
                    </td>
                    <td className={TD}>{r.classification}</td>
                    <td className={TD}>{r.holdingForm ?? "—"}</td>
                    <td className={TD_NUM}>{formatAmount(r.faceValue)}</td>
                    <td className={TD_NUM}>{formatAmount(r.bookValue)}</td>
                    <td className={TD_NUM}>
                      {r.marketValue === null
                        ? "—"
                        : formatAmount(r.marketValue)}
                    </td>
                    <td className={TD}>
                      {r.rating ??
                        (r.securityType === "SLR" ? (
                          "—"
                        ) : (
                          <StateWord tone="warning">Unrated</StateWord>
                        ))}
                    </td>
                    <td className={TD}>{formatDay(r.maturityDate)}</td>
                    {canManage && (
                      <td className={TD}>
                        <DeleteHoldingButton
                          id={r.id}
                          label={r.securityName ?? r.isin ?? "this holding"}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
