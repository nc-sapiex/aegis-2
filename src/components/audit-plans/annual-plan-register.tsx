import type {
  AnnualPlanVersionView,
  AnnualPlanYearView,
} from "@/data-access/annual-plans";
import {
  statusWord,
  type AnnualPlanAction,
} from "@/lib/annual-plan-state-machine";
import type { AnnualPlanStatus } from "@/generated/prisma/enums";
import { fiscalYearLabel } from "@/lib/fiscal-year";
import { cn, formatDate } from "@/lib/utils";
import { AnnualPlanActions } from "./annual-plan-actions";

export type AnnualPlanYearRow = AnnualPlanYearView & {
  actions: { action: AnnualPlanAction; label: string }[];
  blockedReason: string | null;
};

const STATE_INK: Record<AnnualPlanStatus, string> = {
  DRAFT: "text-[color:hsl(var(--muted-foreground))]",
  SUBMITTED: "text-[color:hsl(var(--warning))]",
  APPROVED: "text-[color:hsl(var(--success))]",
  BOARD_APPROVED: "text-[color:hsl(var(--success))]",
  SUPERSEDED: "text-[color:hsl(var(--muted-foreground))]",
};

const REF = "text-[12.5px] text-[color:hsl(var(--muted-foreground))]";
const LINK = "text-[color:hsl(var(--primary))] underline underline-offset-2";

function exportHref(id: string) {
  return `/api/exports/annual-plan?id=${id}`;
}

/** "Submitted by R. Rao on 03 Dec 2026" — who moved the version last. */
export function lastActLine(v: AnnualPlanVersionView): string {
  const by = (p: { name: string } | null) => (p ? ` by ${p.name}` : "");
  const on = (d: Date | null) => (d ? ` on ${formatDate(d)}` : "");
  switch (v.status) {
    case "SUBMITTED":
      return `Submitted${by(v.submittedBy)}${on(v.submittedAt)}`;
    case "APPROVED":
      return `Approved${by(v.approvedBy)}${on(v.approvedAt)}`;
    case "BOARD_APPROVED":
      return `ACB approved${on(v.boardApprovedAt)}`;
    case "SUPERSEDED":
      return v.boardApprovedAt
        ? `Superseded · was ACB approved${on(v.boardApprovedAt)}`
        : `Superseded · was approved${by(v.approvedBy)}${on(v.approvedAt)}`;
    case "DRAFT":
      return v.returnReason
        ? `Returned${v.submittedBy ? ` to ${v.submittedBy.name}` : ""}`
        : `Draft${by(v.createdBy)}${on(v.createdAt)}`;
  }
}

function StateWord({ v }: { v: AnnualPlanVersionView }) {
  const returned = v.status === "DRAFT" && v.returnReason;
  return (
    <span
      className={cn(
        "text-[11px] tracking-[0.06em] uppercase",
        returned ? "text-[color:hsl(var(--warning))]" : STATE_INK[v.status],
      )}
    >
      {returned ? "Returned" : statusWord(v.status)}
    </span>
  );
}

/**
 * Annual plan approval register: one status strip per fiscal year (its
 * current version), the one action the viewer may take, Export for Board,
 * and the version history.
 */
export function AnnualPlanRegister({ years }: { years: AnnualPlanYearRow[] }) {
  return (
    <section
      aria-labelledby="annual-plan-approval"
      className="border-t border-[color:hsl(var(--foreground))] pt-3"
    >
      <h2 id="annual-plan-approval" className="text-[17px]">
        Annual plan approval
      </h2>

      {years.length === 0 ? (
        <p className={cn(REF, "mt-2")}>
          No annual plan yet. Commit a generated plan below; it starts as a
          draft for submission to the CAE.
        </p>
      ) : (
        <ul className="mt-1">
          {years.map((year) => {
            const v = year.current;
            const fy = fiscalYearLabel(year.fiscalYear);
            const history = year.versions.filter((h) => h.id !== v.id);
            return (
              <li
                key={year.fiscalYear}
                className="border-b border-[color:hsl(var(--border))] py-3"
                data-testid={`annual-plan-${fy}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-[16px] tabular-nums">
                      FY {fy} · v{v.version} · {lastActLine(v)}
                    </p>
                    <p className={cn(REF, "tabular-nums")}>
                      <StateWord v={v} /> · {v.engagementCount} engagement
                      {v.engagementCount === 1 ? "" : "s"} ·{" "}
                      <a className={LINK} href={exportHref(v.id)}>
                        Export for Board
                      </a>
                    </p>
                    {v.status === "DRAFT" && v.returnReason && (
                      <p className="border-l-2 border-[color:hsl(var(--warning))] pl-2 text-[13px]">
                        <span className={REF}>Reason: </span>
                        {v.returnReason}
                      </p>
                    )}
                    {v.status === "BOARD_APPROVED" && (
                      <p className={REF}>
                        Resolution {v.boardResolutionRef}
                        {v.approvedBy
                          ? ` · approved by ${v.approvedBy.name}${v.approvedAt ? ` on ${formatDate(v.approvedAt)}` : ""}`
                          : ""}
                        {v.submittedBy
                          ? ` · submitted by ${v.submittedBy.name}`
                          : ""}
                      </p>
                    )}
                  </div>

                  <AnnualPlanActions
                    annualPlanId={v.id}
                    fiscalYearLabel={fy}
                    version={v.version}
                    actions={year.actions}
                    blockedReason={year.blockedReason}
                  />
                </div>

                {history.length > 0 && (
                  <details className="mt-2">
                    <summary className={cn(REF, "cursor-pointer underline")}>
                      Version history ({history.length} earlier)
                    </summary>
                    <ol className="mt-1">
                      {history.map((h) => (
                        <li
                          key={h.id}
                          className="flex flex-wrap items-baseline gap-x-2 border-t border-[color:hsl(var(--border))] py-1.5 text-[13px] tabular-nums"
                        >
                          <span>v{h.version}</span>
                          <StateWord v={h} />
                          <span className={REF}>{lastActLine(h)}</span>
                          {h.boardResolutionRef && (
                            <span className={REF}>
                              · Resolution {h.boardResolutionRef}
                            </span>
                          )}
                          {h.hasSnapshot && (
                            <a
                              className={cn(LINK, "text-[12.5px]")}
                              href={exportHref(h.id)}
                            >
                              Export for Board
                            </a>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
