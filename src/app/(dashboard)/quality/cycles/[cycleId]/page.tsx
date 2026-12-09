import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getQaCycleDetail,
  listActionOwnerCandidates,
} from "@/data-access/quality";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { QA_RATING_LABELS, isQaRating } from "@/lib/qa-assessment-engine";
import { cn, formatDate } from "@/lib/utils";
import { CriterionRegister } from "@/components/quality/criterion-register";
import { CompleteCycleForm } from "@/components/quality/complete-cycle-form";
import { ActionsTable } from "@/components/quality/actions-table";
import { q } from "@/components/quality/styles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function QaCyclePage({
  params,
}: {
  params: Promise<{ cycleId: string }>;
}) {
  await requirePermission("qa_assessment:read");
  const session = await requireFeature(MODULE_FLAGS.quality);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "qa_assessment:manage");

  const { cycleId } = await params;
  if (!UUID.test(cycleId)) notFound();
  const asOf = new Date();
  const cycle = await getQaCycleDetail(tenantId, cycleId, asOf);
  if (!cycle) notFound();

  const open = cycle.status === "IN_PROGRESS";
  // Ratings freeze at completion; remediation actions can still be raised.
  const owners = canManage ? await listActionOwnerCandidates(tenantId) : [];
  const gapCountByGroup = new Map<string, number>();
  for (const g of cycle.gaps) {
    gapCountByGroup.set(
      g.groupCode,
      (gapCountByGroup.get(g.groupCode) ?? 0) + 1,
    );
  }
  const titleByGroup = new Map(
    cycle.criteria.map((c) => [c.groupCode, c.groupTitle]),
  );
  const actionCount = new Map<string, number>();
  for (const a of cycle.actions) {
    if (a.assessmentId && a.status !== "CANCELLED") {
      actionCount.set(
        a.assessmentId,
        (actionCount.get(a.assessmentId) ?? 0) + 1,
      );
    }
  }
  const criterionById = new Map(cycle.criteria.map((c) => [c.id, c]));

  return (
    <div className="space-y-10">
      <div className="space-y-1">
        <Link href="/quality" className={q.link}>
          Quality of internal audit
        </Link>
        <h1 className="text-[27px]">{cycle.title}</h1>
        <p className={cn("text-[13px] tabular-nums", q.muted)}>
          Framework {cycle.frameworkVersion}
          {cycle.externalAssessor &&
            ` · External assessor: ${cycle.externalAssessor}`}
          {" · "}
          {cycle.summary.rated} of {cycle.summary.total} rated ·{" "}
          {cycle.summary.gaps} gaps
        </p>
        <div className="flex flex-wrap items-center gap-4 pt-1">
          {cycle.status === "COMPLETED" ? (
            <span className={cn(q.stateWord, q.success)}>
              Completed
              {cycle.completedAt && ` ${formatDate(cycle.completedAt)}`}
              {cycle.completedByName && ` by ${cycle.completedByName}`}
            </span>
          ) : (
            <span className={cn(q.stateWord, q.muted)}>In progress</span>
          )}
          <a
            href={`/api/exports/quality/${cycle.id}`}
            className={q.link}
            download
          >
            Download QA pack (xlsx)
          </a>
        </div>
      </div>

      <section aria-labelledby="opinion-heading" className="space-y-2">
        <h2 id="opinion-heading" className={q.sectionTitle}>
          Overall conformance
        </h2>
        <p className="text-[16px]">
          {cycle.status === "COMPLETED"
            ? isQaRating(cycle.overallRating)
              ? QA_RATING_LABELS[cycle.overallRating]
              : "No applicable criteria"
            : cycle.summary.overall
              ? `${QA_RATING_LABELS[cycle.summary.overall]} (provisional until completed)`
              : "Rate every criterion to see the overall conformance."}
        </p>
        {cycle.summaryText && (
          <p className={cn("text-[13px]", q.muted)}>{cycle.summaryText}</p>
        )}
        {canManage && open && (
          <CompleteCycleForm
            cycleId={cycle.id}
            unrated={cycle.summary.unrated}
          />
        )}
      </section>

      <section aria-labelledby="gaps-heading" className="space-y-3">
        <h2 id="gaps-heading" className={q.sectionTitle}>
          Gap analysis
        </h2>
        {cycle.gaps.length === 0 ? (
          <p className={cn("text-[13px]", q.muted)}>
            No gaps identified so far.
          </p>
        ) : (
          <table className="w-full border-collapse tabular-nums">
            <thead>
              <tr>
                <th className={q.th}>Criterion</th>
                <th className={q.th}>Rating</th>
                <th className={cn(q.th, "text-right")}>Open</th>
                <th className={cn(q.th, "text-right")}>Overdue</th>
                <th className={cn(q.th, "text-right")}>Completed</th>
                <th className={q.th}>State</th>
              </tr>
            </thead>
            <tbody>
              {cycle.gaps.map((g) => (
                <tr key={g.assessmentId}>
                  <td className={q.td}>
                    <div>{g.criterionCode}</div>
                    <div className={cn("text-[12.5px]", q.muted)}>
                      {criterionById.get(g.assessmentId)?.text}
                    </div>
                  </td>
                  <td className={q.td}>
                    <span
                      className={cn(
                        q.stateWord,
                        g.rating === "DOES_NOT_CONFORM"
                          ? q.destructive
                          : q.warning,
                      )}
                    >
                      {QA_RATING_LABELS[g.rating]}
                    </span>
                  </td>
                  <td className={cn(q.td, "text-right")}>{g.openActions}</td>
                  <td className={cn(q.td, "text-right")}>{g.overdueActions}</td>
                  <td className={cn(q.td, "text-right")}>
                    {g.completedActions}
                  </td>
                  <td className={q.td}>
                    <span
                      className={cn(
                        q.stateWord,
                        g.unaddressed
                          ? q.warning
                          : g.remediated
                            ? q.success
                            : q.muted,
                      )}
                    >
                      {g.unaddressed
                        ? "No action"
                        : g.remediated
                          ? "Remediated"
                          : "In remediation"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="actions-heading" className="space-y-3">
        <h2 id="actions-heading" className={q.sectionTitle}>
          Improvement actions
        </h2>
        <ActionsTable
          actions={cycle.actions.map((a) => ({
            id: a.id,
            cycleId: a.cycleId,
            cycleTitle: a.cycleTitle,
            criterionCode: a.criterionCode,
            title: a.title,
            ownerId: a.ownerId,
            ownerName: a.ownerName,
            targetDate: a.targetDate.toISOString(),
            status: a.status,
            closureNote: a.closureNote,
          }))}
          asOf={asOf.toISOString()}
          currentUserId={session.user.id}
          canManage={canManage}
          showCycle={false}
        />
      </section>

      <section aria-labelledby="criteria-heading" className="space-y-3">
        <h2 id="criteria-heading" className={q.sectionTitle}>
          Criteria
        </h2>
        <CriterionRegister
          groups={cycle.summary.groups.map((g) => ({
            groupCode: g.groupCode,
            groupTitle: titleByGroup.get(g.groupCode) ?? g.groupCode,
            total: g.total,
            rated: g.rated,
            gaps: gapCountByGroup.get(g.groupCode) ?? 0,
            conformancePct: g.conformancePct,
          }))}
          criteria={cycle.criteria.map((c) => ({
            id: c.id,
            criterionCode: c.criterionCode,
            groupCode: c.groupCode,
            groupTitle: c.groupTitle,
            text: c.text,
            rating: c.rating,
            evidence: c.evidence,
            remarks: c.remarks,
            ratedByName: c.ratedByName,
            actionCount: actionCount.get(c.id) ?? 0,
          }))}
          readOnly={!canManage || !open}
          canRaise={canManage}
          owners={owners}
        />
      </section>
    </div>
  );
}
