import Link from "next/link";
import { formatAmount } from "@/lib/format-amount";
import type { IracBranchSummary } from "@/lib/irac-engine";
import { LINK, MUTED, TABLE, TD, TD_NUM, TH, TH_NUM } from "./styles";

/** Branch-wise deviation register for one run (server component). */
export function BranchRegister({
  runId,
  rows,
  branches,
  activeBranchId,
}: {
  runId: string;
  rows: IracBranchSummary[];
  branches: Map<string, { code: string; name: string }>;
  activeBranchId?: string;
}) {
  if (rows.length === 0) {
    return <p className={`text-[13px] ${MUTED}`}>No accounts in this run.</p>;
  }
  return (
    <table className={TABLE}>
      <thead>
        <tr>
          <th className={TH}>Branch</th>
          <th className={TH_NUM}>Accounts</th>
          <th className={TH_NUM}>Outstanding</th>
          <th className={TH_NUM}>NPA per bank</th>
          <th className={TH_NUM}>NPA per IRAC</th>
          <th className={TH_NUM}>Class mismatches</th>
          <th className={TH_NUM}>Provision shortfall</th>
          <th className={TH_NUM}>Exceptions</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b) => {
          const br = branches.get(b.branchId);
          const active = b.branchId === activeBranchId;
          return (
            <tr
              key={b.branchId}
              className={
                active
                  ? "shadow-[inset_2px_0_0_hsl(var(--primary))]"
                  : undefined
              }
            >
              <td className={`${TD} pl-2`}>
                <Link
                  href={`/irac/runs/${runId}?branch=${b.branchId}#exceptions`}
                  className={LINK}
                >
                  {br ? `${br.code} · ${br.name}` : "Unknown branch"}
                </Link>
              </td>
              <td className={TD_NUM}>{b.accounts}</td>
              <td className={TD_NUM}>{formatAmount(b.outstanding)}</td>
              <td className={TD_NUM}>{b.bankNpaAccounts}</td>
              <td
                className={`${TD_NUM} ${b.computedNpaAccounts > b.bankNpaAccounts ? "text-[color:hsl(var(--destructive))]" : ""}`}
              >
                {b.computedNpaAccounts}
              </td>
              <td className={TD_NUM}>{b.classificationMismatches}</td>
              <td
                className={`${TD_NUM} ${b.provisionShortfall > 0 ? "text-[color:hsl(var(--destructive))]" : ""}`}
              >
                {formatAmount(b.provisionShortfall)}
              </td>
              <td className={TD_NUM}>{b.exceptions}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
