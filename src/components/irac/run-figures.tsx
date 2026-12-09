import { formatAmount } from "@/lib/format-amount";
import type { IracRunSummary } from "@/lib/irac-engine";
import { MUTED } from "./styles";

/** One line of run totals: a definition list, not cards. */
export function RunFigures({ summary }: { summary: IracRunSummary }) {
  const items: [string, string, boolean?][] = [
    ["Accounts", String(summary.accounts)],
    ["Outstanding", formatAmount(summary.outstanding)],
    ["NPA per bank", String(summary.bankNpaAccounts)],
    [
      "NPA per IRAC",
      String(summary.computedNpaAccounts),
      summary.computedNpaAccounts > summary.bankNpaAccounts,
    ],
    ["Provision held", formatAmount(summary.bankProvision)],
    ["Provision required", formatAmount(summary.requiredProvision)],
    [
      "Shortfall",
      formatAmount(summary.provisionShortfall),
      summary.provisionShortfall > 0,
    ],
    ["Exceptions", String(summary.exceptions), summary.exceptions > 0],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[color:hsl(var(--foreground))] pt-3 tabular-nums sm:grid-cols-4 lg:grid-cols-8">
      {items.map(([label, value, alert]) => (
        <div key={label}>
          <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
            {label}
          </dt>
          <dd
            className={`text-[16px] ${alert ? "text-[color:hsl(var(--destructive))]" : ""}`}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
