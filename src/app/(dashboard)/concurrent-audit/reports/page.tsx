import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { formatAmount } from "@/lib/format-amount";
import { getMonthlyReport } from "@/data-access/concurrent-audit";
import {
  nextPeriod,
  periodContaining,
  periodLabel,
  previousPeriod,
  scopeAreaLabel,
} from "@/lib/concurrent-audit-engine";
import { ConcurrentAuditNav } from "@/components/concurrent-audit/module-nav";

interface PageProps {
  searchParams: Promise<{ month?: string }>;
}

/**
 * Monthly concurrent audit report summary per branch (SDD M15): checkpoints
 * covered, exceptions and serious irregularities by area, amount involved,
 * links to RBIA observations, and checkpoints excepted three months running.
 */
export default async function ConcurrentReportsPage({
  searchParams,
}: PageProps) {
  const session = await requirePermission("concurrent_audit:read");
  await requireFeature(MODULE_FLAGS.concurrentAudit);
  const { month: monthParam } = await searchParams;

  const today = new Date().toISOString().slice(0, 10);
  const anchor =
    monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)
      ? `${monthParam}-01`
      : today;
  const month = periodContaining(anchor <= today ? anchor : today, "MONTHLY");
  const prev = previousPeriod(month, "MONTHLY");
  const next = nextPeriod(month, "MONTHLY");

  const rows = await getMonthlyReport(session, month);
  const totals = rows.reduce(
    (t, r) => ({
      checked: t.checked + r.checked,
      exceptions: t.exceptions + r.exceptions,
      serious: t.serious + r.serious,
      paise: t.paise + Math.round(r.amountInvolved * 100),
    }),
    { checked: 0, exceptions: 0, serious: 0, paise: 0 },
  );

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-[27px]">Concurrent audit monthly report</h1>
        <ConcurrentAuditNav
          current="/concurrent-audit/reports"
          canManage={hasPermission(
            session.user.roles,
            "concurrent_audit:manage",
          )}
        />
      </div>

      <nav aria-label="Month" className="flex items-center gap-4 text-[13px]">
        <Link
          href={`/concurrent-audit/reports?month=${prev.start.slice(0, 7)}`}
          className="text-[color:var(--primary)] underline"
        >
          Previous
        </Link>
        <span className="text-[16px] font-semibold tabular-nums">
          {periodLabel(month, "MONTHLY")}
        </span>
        {next.start <= today ? (
          <Link
            href={`/concurrent-audit/reports?month=${next.start.slice(0, 7)}`}
            className="text-[color:var(--primary)] underline"
          >
            Next
          </Link>
        ) : (
          <span className="text-[color:var(--muted-foreground)]">Next</span>
        )}
      </nav>

      <p className="text-[13px] text-[color:var(--muted-foreground)] tabular-nums">
        {rows.length} branch{rows.length === 1 ? "" : "es"} or functions ·{" "}
        {totals.checked} checkpoints · {totals.exceptions} exceptions ·{" "}
        {totals.serious} serious · {formatAmount(totals.paise / 100)} involved
      </p>

      {rows.length === 0 ? (
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          Nothing recorded for this month.
        </p>
      ) : (
        <table className="w-full text-[14px] tabular-nums">
          <thead>
            <tr className="border-b border-[color:var(--foreground)] text-left text-[12px] text-[color:var(--muted-foreground)]">
              <th className="py-2 pr-4 font-normal">Branch or function</th>
              <th className="py-2 pr-4 text-right font-normal">Checked</th>
              <th className="py-2 pr-4 text-right font-normal">Satisfactory</th>
              <th className="py-2 pr-4 text-right font-normal">Exceptions</th>
              <th className="py-2 pr-4 text-right font-normal">Serious</th>
              <th className="py-2 pr-4 text-right font-normal">Amount</th>
              <th className="py-2 pr-4 text-right font-normal">
                Linked to RBIA
              </th>
              <th className="py-2 font-normal">By area</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.entityKey}
                className="border-b border-[color:var(--border)] align-top"
              >
                <td className="py-2.5 pr-4">
                  {r.entityLabel}
                  {r.persistent.length > 0 && (
                    <span className="block text-[11px] tracking-wide text-[color:var(--warning)] uppercase">
                      Persistent: {r.persistent.join(", ")}
                    </span>
                  )}
                </td>
                <td className="py-2.5 pr-4 text-right">{r.checked}</td>
                <td className="py-2.5 pr-4 text-right">{r.satisfactory}</td>
                <td className="py-2.5 pr-4 text-right">{r.exceptions}</td>
                <td
                  className={
                    r.serious > 0
                      ? "py-2.5 pr-4 text-right text-[color:var(--destructive)]"
                      : "py-2.5 pr-4 text-right"
                  }
                >
                  {r.serious}
                </td>
                <td className="py-2.5 pr-4 text-right">
                  {formatAmount(r.amountInvolved)}
                </td>
                <td className="py-2.5 pr-4 text-right">{r.linkedToRbia}</td>
                <td className="py-2.5 text-[12.5px] text-[color:var(--muted-foreground)]">
                  {r.byArea.length === 0
                    ? "No exceptions"
                    : r.byArea
                        .map(
                          (a) =>
                            `${scopeAreaLabel(a.scopeArea)} ${a.exceptions + a.serious}${a.serious ? ` (${a.serious} serious)` : ""}`,
                        )
                        .join(" · ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[12.5px] text-[color:var(--muted-foreground)]">
        Persistent marks a checkpoint excepted in this month and the two before
        it: a signal for higher RAM risk and wider RBIA coverage.
      </p>
    </div>
  );
}
