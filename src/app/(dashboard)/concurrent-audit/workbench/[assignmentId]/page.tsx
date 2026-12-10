import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getAssignment, getWorkbench } from "@/data-access/concurrent-audit";
import {
  isIsoDate,
  isPeriodWithinAssignment,
  nextPeriod,
  periodContaining,
  previousPeriod,
} from "@/lib/concurrent-audit-engine";
import { Workbench } from "@/components/concurrent-audit/workbench";
import { formatTimestamp } from "@/components/concurrent-audit/format";

interface PageProps {
  params: Promise<{ assignmentId: string }>;
  searchParams: Promise<{ period?: string }>;
}

/**
 * Rapid entry workbench (SDD M15, p.60): every checkpoint of the
 * assignment's scope templates for one week or month, marked pass,
 * exception or serious irregularity. Only the assigned auditor writes;
 * management sees the same register read-only.
 */
export default async function ConcurrentWorkbenchPage({
  params,
  searchParams,
}: PageProps) {
  const session = await requirePermission("concurrent_audit:read");
  await requireFeature(MODULE_FLAGS.concurrentAudit);
  const { assignmentId } = await params;
  const { period: periodParam } = await searchParams;

  const assignment = await getAssignment(session, assignmentId);
  if (!assignment) notFound();

  const today = new Date().toISOString().slice(0, 10);
  const anchor =
    periodParam && isIsoDate(periodParam) && periodParam <= today
      ? periodParam
      : today;
  const period = periodContaining(anchor, assignment.periodicity);

  const data = await getWorkbench(session, assignmentId, period);
  if (!data) notFound();

  const span = { startDate: assignment.startDate, endDate: assignment.endDate };
  const prev = previousPeriod(period, assignment.periodicity);
  const next = nextPeriod(period, assignment.periodicity);
  const workable = isPeriodWithinAssignment(period, span, today);

  const isAssignee = assignment.auditorId === session.user.id;
  const readOnly =
    !isAssignee ||
    !assignment.isActive ||
    !workable ||
    data.periodStatus !== "OPEN" ||
    !hasPermission(session.user.roles, "concurrent_audit:execute");

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Link
          href="/concurrent-audit"
          className="text-[13px] text-[color:var(--primary)] underline"
        >
          Concurrent audit
        </Link>
        <h1 className="text-[27px]">{assignment.entityLabel}</h1>
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          {assignment.auditorName}
          {assignment.firmName && ` · ${assignment.firmName}`} ·{" "}
          {assignment.periodicity === "WEEKLY" ? "Weekly" : "Monthly"}
        </p>
      </div>

      <nav
        aria-label="Period"
        className="flex items-center gap-4 text-[13px] tabular-nums"
      >
        {isPeriodWithinAssignment(prev, span, today) ? (
          <Link
            href={`/concurrent-audit/workbench/${assignmentId}?period=${prev.start}`}
            className="text-[color:var(--primary)] underline"
          >
            Previous
          </Link>
        ) : (
          <span className="text-[color:var(--muted-foreground)]">Previous</span>
        )}
        <span className="text-[16px] font-semibold">{data.periodLabel}</span>
        {isPeriodWithinAssignment(next, span, today) ? (
          <Link
            href={`/concurrent-audit/workbench/${assignmentId}?period=${next.start}`}
            className="text-[color:var(--primary)] underline"
          >
            Next
          </Link>
        ) : (
          <span className="text-[color:var(--muted-foreground)]">Next</span>
        )}
        {data.periodStatus === "SUBMITTED" && data.submittedAt && (
          <span className="text-[11px] tracking-wide text-[color:var(--success)] uppercase">
            Submitted {formatTimestamp(data.submittedAt)}
          </span>
        )}
        {!workable && (
          <span className="text-[12.5px] text-[color:var(--muted-foreground)]">
            Outside the assignment period
          </span>
        )}
      </nav>

      <Workbench
        assignmentId={assignmentId}
        periodStart={period.start}
        readOnly={readOnly}
        templates={data.templates}
        entries={data.entries}
      />
    </div>
  );
}
