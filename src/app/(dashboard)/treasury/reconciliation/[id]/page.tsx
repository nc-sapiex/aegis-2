import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getReconciliation } from "@/data-access/treasury";
import { describeRegisterPeriod } from "@/lib/treasury-engine";
import { StateWord, type StateTone } from "@/components/treasury/state-word";
import { formatAmount, formatDay } from "@/components/treasury/format";
import {
  LINK,
  PAGE_LEDE,
  PAGE_TITLE,
  TABLE,
  TABLE_HEAD,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/treasury/styles";

const STATUS: Record<string, { label: string; tone: StateTone }> = {
  MATCHED: { label: "Matched", tone: "ok" },
  DIFFERENCE: { label: "Difference", tone: "breach" },
  REGISTER_ONLY: { label: "Not in statement", tone: "breach" },
  STATEMENT_ONLY: { label: "Not in register", tone: "breach" },
};

export default async function TreasuryReconciliationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const recon = await getReconciliation(session.user.tenantId, id);
  if (!recon) notFound();

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>
          {recon.source} reconciliation, {describeRegisterPeriod(recon.period)}
        </h1>
        <p className={PAGE_LEDE}>
          Statement {recon.statementFileName} dated{" "}
          {formatDay(recon.statementDate)} · {recon.matchedCount} matched ·{" "}
          {recon.differenceCount} difference · {recon.registerOnlyCount} not in
          statement · {recon.statementOnlyCount} not in register ·{" "}
          <Link href="/treasury/reconciliation" className={LINK}>
            All reconciliations
          </Link>
        </p>
      </div>

      <table className={TABLE}>
        <thead className={TABLE_HEAD}>
          <tr>
            <th className={TH}>ISIN</th>
            <th className={TH_NUM}>Register face value</th>
            <th className={TH_NUM}>Statement face value</th>
            <th className={TH_NUM}>Register − statement</th>
            <th className={TH}>Result</th>
          </tr>
        </thead>
        <tbody>
          {recon.lines.map((l) => {
            const s = STATUS[l.status] ?? { label: l.status, tone: "muted" };
            return (
              <tr key={l.id}>
                <td className={TD}>{l.isin}</td>
                <td className={TD_NUM}>
                  {l.registerFace === null ? "—" : formatAmount(l.registerFace)}
                </td>
                <td className={TD_NUM}>
                  {l.statementFace === null
                    ? "—"
                    : formatAmount(l.statementFace)}
                </td>
                <td className={TD_NUM}>{formatAmount(l.difference)}</td>
                <td className={TD}>
                  <StateWord tone={s.tone}>{s.label}</StateWord>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
