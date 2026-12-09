import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  listQaActions,
  listQaCycles,
  loadIaKpiInputs,
} from "@/data-access/quality";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getCurrentFiscalYear } from "@/lib/fiscal-year";
import { computeIaKpis } from "@/lib/ia-kpi-engine";
import { QA_RATING_LABELS, isQaRating } from "@/lib/qa-assessment-engine";
import { cn, formatDate } from "@/lib/utils";
import { KpiRegister } from "@/components/quality/kpi-register";
import { NewCycleForm } from "@/components/quality/new-cycle-form";
import { ActionsTable } from "@/components/quality/actions-table";
import { q } from "@/components/quality/styles";

const KIND_LABEL = {
  INTERNAL_ANNUAL: "Internal",
  EXTERNAL_PERIODIC: "External",
} as const;

function fyLabel(year: number): string {
  return `FY ${year}-${String(year + 1).slice(2)}`;
}

function parseFy(raw: string | string[] | undefined, fallback: number): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : fallback;
}

export default async function QualityPage({
  searchParams,
}: {
  searchParams: Promise<{ fy?: string | string[] }>;
}) {
  await requirePermission("qa_assessment:read");
  const session = await requireFeature(MODULE_FLAGS.quality);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "qa_assessment:manage");

  const currentFy = getCurrentFiscalYear().year;
  const fy = parseFy((await searchParams).fy, currentFy);
  const asOf = new Date();

  const [kpiInputs, cycles, actions] = await Promise.all([
    loadIaKpiInputs(tenantId, fy, asOf),
    listQaCycles(tenantId),
    listQaActions(tenantId),
  ]);
  const kpis = computeIaKpis(kpiInputs);

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-[27px]">Quality of internal audit</h1>
        <p className={cn("text-[13px]", q.muted)}>
          Audit function health, quality assessment cycles and the actions that
          close their gaps.
        </p>
      </div>

      <section aria-labelledby="kpi-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="kpi-heading" className={q.sectionTitle}>
            Audit function health · {fyLabel(fy)}
          </h2>
          <nav aria-label="Fiscal year" className="flex gap-4">
            <Link href={`/quality?fy=${fy - 1}`} className={q.link}>
              {fyLabel(fy - 1)}
            </Link>
            {fy < currentFy && (
              <Link href={`/quality?fy=${fy + 1}`} className={q.link}>
                {fyLabel(fy + 1)}
              </Link>
            )}
          </nav>
        </div>
        <KpiRegister kpis={kpis} />
      </section>

      <section aria-labelledby="cycles-heading" className="space-y-3">
        <h2 id="cycles-heading" className={q.sectionTitle}>
          Assessment cycles
        </h2>
        {canManage && <NewCycleForm defaultYear={currentFy} />}
        {cycles.length === 0 ? (
          <p className={cn("text-[13px]", q.muted)}>
            No quality assessment has been opened yet.
          </p>
        ) : (
          <table className="w-full border-collapse tabular-nums">
            <thead>
              <tr>
                <th className={q.th}>Cycle</th>
                <th className={q.th}>Kind</th>
                <th className={cn(q.th, "text-right")}>Rated</th>
                <th className={cn(q.th, "text-right")}>Gaps</th>
                <th className={cn(q.th, "text-right")}>Open actions</th>
                <th className={q.th}>State</th>
              </tr>
            </thead>
            <tbody>
              {cycles.map((c) => (
                <tr key={c.id}>
                  <td className={q.td}>
                    <Link href={`/quality/cycles/${c.id}`} className={q.link}>
                      {c.title}
                    </Link>
                    {c.externalAssessor && (
                      <div className={cn("text-[12.5px]", q.muted)}>
                        {c.externalAssessor}
                      </div>
                    )}
                  </td>
                  <td className={q.td}>{KIND_LABEL[c.kind]}</td>
                  <td className={cn(q.td, "text-right")}>
                    {c.rated} of {c.criteria}
                  </td>
                  <td className={cn(q.td, "text-right")}>{c.gaps}</td>
                  <td className={cn(q.td, "text-right")}>{c.openActions}</td>
                  <td className={q.td}>
                    {c.status === "COMPLETED" ? (
                      <>
                        <span className={cn(q.stateWord, q.success)}>
                          Completed
                        </span>
                        <div className={cn("text-[12.5px]", q.muted)}>
                          {isQaRating(c.overallRating)
                            ? QA_RATING_LABELS[c.overallRating]
                            : "No opinion"}
                          {c.completedAt && ` · ${formatDate(c.completedAt)}`}
                        </div>
                      </>
                    ) : (
                      <span className={cn(q.stateWord, q.muted)}>
                        In progress
                      </span>
                    )}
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
          actions={actions.map((a) => ({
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
          showCycle
        />
      </section>
    </div>
  );
}
