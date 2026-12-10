import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { formatAmount } from "@/lib/format-amount";
import {
  listAssignments,
  listEscalations,
  seesAllAssignments,
} from "@/data-access/concurrent-audit";
import {
  periodContaining,
  periodLabel,
  scopeAreaLabel,
} from "@/lib/concurrent-audit-engine";
import { ConcurrentAuditNav } from "@/components/concurrent-audit/module-nav";
import { formatTimestamp } from "@/components/concurrent-audit/format";

/**
 * Concurrent audit overview (SDD M15): the signed-in auditor's assignments
 * (or every assignment, for management) with the current period, and the
 * register of escalated serious irregularities.
 */
export default async function ConcurrentAuditPage() {
  const session = await requirePermission("concurrent_audit:read");
  await requireFeature(MODULE_FLAGS.concurrentAudit);

  const canManage = hasPermission(
    session.user.roles,
    "concurrent_audit:manage",
  );
  const [assignments, escalations] = await Promise.all([
    listAssignments(session, { activeOnly: true }),
    listEscalations(session, { limit: 25 }),
  ]);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-[27px]">Concurrent audit</h1>
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          Early-warning checks on designated branches and HO functions, under
          RBI&apos;s concurrent audit directions.
        </p>
        <ConcurrentAuditNav current="/concurrent-audit" canManage={canManage} />
      </div>

      <section aria-labelledby="assignments-heading" className="space-y-2">
        <h2
          id="assignments-heading"
          className="border-b border-[color:var(--foreground)] pb-1 text-[17px] font-semibold"
        >
          {seesAllAssignments(session)
            ? "Active assignments"
            : "My assignments"}
        </h2>
        {assignments.length === 0 ? (
          <p className="text-[13px] text-[color:var(--muted-foreground)]">
            {canManage ? (
              <>
                No assignments yet.{" "}
                <Link
                  href="/concurrent-audit/assignments"
                  className="text-[color:var(--primary)] underline"
                >
                  Assign a concurrent auditor
                </Link>
              </>
            ) : (
              "No concurrent audit is assigned to you."
            )}
          </p>
        ) : (
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-left text-[12px] text-[color:var(--muted-foreground)]">
                <th className="py-2 pr-4 font-normal">Branch or function</th>
                <th className="py-2 pr-4 font-normal">Auditor</th>
                <th className="py-2 pr-4 font-normal">Cadence</th>
                <th className="py-2 font-normal">Current period</th>
              </tr>
            </thead>
            <tbody>
              {assignments.map((a) => {
                const period = periodContaining(today, a.periodicity);
                return (
                  <tr
                    key={a.id}
                    className="border-b border-[color:var(--border)]"
                  >
                    <td className="py-2.5 pr-4">{a.entityLabel}</td>
                    <td className="py-2.5 pr-4">
                      {a.auditorName}
                      {a.firmName && (
                        <span className="block text-[12.5px] text-[color:var(--muted-foreground)]">
                          {a.firmName}
                          {a.firmRegistrationNo &&
                            ` · FRN ${a.firmRegistrationNo}`}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      {a.periodicity === "WEEKLY" ? "Weekly" : "Monthly"}
                    </td>
                    <td className="py-2.5">
                      <Link
                        href={`/concurrent-audit/workbench/${a.id}?period=${period.start}`}
                        className="text-[color:var(--primary)] underline"
                      >
                        {periodLabel(period, a.periodicity)}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="serious-heading" className="space-y-2">
        <h2
          id="serious-heading"
          className="border-b border-[color:var(--foreground)] pb-1 text-[17px] font-semibold"
        >
          Serious irregularities escalated
        </h2>
        {escalations.length === 0 ? (
          <p className="text-[13px] text-[color:var(--muted-foreground)]">
            None escalated.
          </p>
        ) : (
          <ul>
            {escalations.map((e) => (
              <li
                key={e.id}
                className="grid grid-cols-[11rem_1fr] gap-4 border-b border-[color:var(--border)] py-2.5"
              >
                <div className="text-[12.5px] text-[color:var(--muted-foreground)] tabular-nums">
                  {formatTimestamp(e.escalatedAt)}
                  <span className="block text-[11px] tracking-wide text-[color:var(--destructive)] uppercase">
                    Serious irregularity
                  </span>
                </div>
                <div>
                  <Link
                    href={`/concurrent-audit/workbench/${e.assignmentId}?period=${e.periodStart}`}
                    className="text-[16px] text-[color:var(--primary)] underline"
                  >
                    {e.entityLabel}
                  </Link>
                  <p className="text-[14px]">
                    {scopeAreaLabel(e.scopeArea)} · {e.checkpointCode}{" "}
                    {e.checkpointText}
                  </p>
                  <p className="text-[12.5px] text-[color:var(--muted-foreground)]">
                    {e.amount !== null && (
                      <span className="tabular-nums">
                        {formatAmount(e.amount)} ·{" "}
                      </span>
                    )}
                    {e.remarks}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
