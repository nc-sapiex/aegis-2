import Link from "next/link";
import { cn, formatDate } from "@/lib/utils";
import type { IssueBoardFilters, IssueBoardRow } from "@/data-access/issues";
import {
  AGEING_BUCKETS,
  AGEING_BUCKET_LABELS,
  type BoardSummary,
} from "@/lib/action-plan-engine";
import {
  ISSUE_SEVERITIES,
  ISSUE_SOURCES,
  ISSUE_SOURCE_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  type IssueSource,
  type IssueStatus,
} from "@/lib/issue-state-machine";
import * as s from "./styles";

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

function filterHref(next: IssueBoardFilters): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
  const q = params.toString();
  return q ? `/issues?${q}` : "/issues";
}

function SummaryTable({
  title,
  rows,
  showOverdue = true,
}: {
  title: string;
  rows: { label: string; open: number; overdue?: number; href: string }[];
  showOverdue?: boolean;
}) {
  return (
    <section aria-label={title}>
      <table className={s.register}>
        <thead>
          <tr className={s.registerHead}>
            <th className={s.cell} scope="col">
              {title}
            </th>
            <th className={cn(s.cell, "text-right")} scope="col">
              Open
            </th>
            {showOverdue && (
              <th className={cn(s.cell, "text-right")} scope="col">
                Overdue
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={s.registerRow}>
              <td className={s.cell}>
                <Link href={r.href} className="hover:underline">
                  {r.label}
                </Link>
              </td>
              <td className={cn(s.cell, "text-right")}>{r.open}</td>
              {showOverdue && (
                <td
                  className={cn(
                    s.cell,
                    "text-right",
                    (r.overdue ?? 0) > 0 &&
                      "text-[color:hsl(var(--destructive))]",
                  )}
                >
                  {r.overdue ?? 0}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function IssueBoard({
  rows,
  summary,
  filters,
  canManage,
}: {
  rows: IssueBoardRow[];
  summary: BoardSummary;
  filters: IssueBoardFilters;
  canManage: boolean;
}) {
  const view = filters.view ?? "open";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className={s.pageTitle}>Issues</h1>
          <p className={s.meta}>
            {summary.open} open across every source, {summary.overdue} past
            their due date.
          </p>
        </div>
        {canManage && (
          <Link href="/issues/new" className={s.primaryButton}>
            Raise issue
          </Link>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <SummaryTable
          title="By source"
          rows={ISSUE_SOURCES.map((src) => ({
            label: ISSUE_SOURCE_LABELS[src],
            open: summary.bySource[src].open,
            overdue: summary.bySource[src].overdue,
            href: filterHref({ view, source: src }),
          }))}
        />
        <SummaryTable
          title="By severity"
          rows={ISSUE_SEVERITIES.map((sev) => ({
            label: SEVERITY_LABEL[sev],
            open: summary.bySeverity[sev].open,
            overdue: summary.bySeverity[sev].overdue,
            href: filterHref({ view, severity: sev }),
          }))}
        />
        <SummaryTable
          title="Ageing"
          showOverdue={false}
          rows={AGEING_BUCKETS.map((b) => ({
            label: AGEING_BUCKET_LABELS[b],
            open: summary.byAgeing[b],
            href: filterHref({ view: b === "NOT_DUE" ? "open" : "overdue" }),
          }))}
        />
      </div>

      <section aria-label="Severity by ageing">
        <table className={s.register}>
          <thead>
            <tr className={s.registerHead}>
              <th className={s.cell} scope="col">
                Severity × ageing
              </th>
              {AGEING_BUCKETS.map((b) => (
                <th key={b} className={cn(s.cell, "text-right")} scope="col">
                  {AGEING_BUCKET_LABELS[b]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ISSUE_SEVERITIES.map((sev) => (
              <tr key={sev} className={s.registerRow}>
                <th scope="row" className={cn(s.cell, "text-left font-normal")}>
                  {SEVERITY_LABEL[sev]}
                </th>
                {AGEING_BUCKETS.map((b) => (
                  <td key={b} className={cn(s.cell, "text-right")}>
                    {summary.severityAgeing[sev][b]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <form
        method="get"
        action="/issues"
        className="flex flex-wrap items-end gap-3"
        aria-label="Filter issues"
      >
        <label className="space-y-1">
          <span className={s.label}>Show</span>
          <select name="view" defaultValue={view} className={s.input}>
            <option value="open">Open</option>
            <option value="overdue">Overdue</option>
            <option value="all">All, including finished</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={s.label}>Source</span>
          <select
            name="source"
            defaultValue={filters.source ?? ""}
            className={s.input}
          >
            <option value="">Any source</option>
            {ISSUE_SOURCES.map((src) => (
              <option key={src} value={src}>
                {ISSUE_SOURCE_LABELS[src]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={s.label}>Severity</span>
          <select
            name="severity"
            defaultValue={filters.severity ?? ""}
            className={s.input}
          >
            <option value="">Any severity</option>
            {ISSUE_SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {SEVERITY_LABEL[sev]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={s.label}>Status</span>
          <select
            name="status"
            defaultValue={filters.status ?? ""}
            className={s.input}
          >
            <option value="">Any status</option>
            {ISSUE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {ISSUE_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={s.button}>
          Apply
        </button>
        <Link href="/issues" className={cn(s.link, "text-[13px]")}>
          Clear
        </Link>
      </form>

      <section aria-label="Issue register">
        <p className={cn(s.meta, "mb-1")}>{rows.length} issues shown</p>
        {rows.length === 0 ? (
          <p
            className={cn(
              s.meta,
              "border-t border-[color:hsl(var(--foreground))] py-6",
            )}
          >
            No issues match these filters.
          </p>
        ) : (
          <table className={s.register}>
            <thead>
              <tr className={s.registerHead}>
                <th className={s.cell} scope="col">
                  Code
                </th>
                <th className={s.cell} scope="col">
                  Issue
                </th>
                <th className={s.cell} scope="col">
                  Source
                </th>
                <th className={s.cell} scope="col">
                  Severity
                </th>
                <th className={s.cell} scope="col">
                  Owner
                </th>
                <th className={s.cell} scope="col">
                  Due
                </th>
                <th className={cn(s.cell, "text-right")} scope="col">
                  Overdue
                </th>
                <th className={cn(s.cell, "text-right")} scope="col">
                  Done
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={s.registerRow}>
                  <td className={cn(s.cell, "whitespace-nowrap")}>
                    <Link href={`/issues/${r.id}`} className={s.link}>
                      {r.issueCode ?? "—"}
                    </Link>
                    <div className={s.statusWord(r.status)}>
                      {ISSUE_STATUS_LABELS[r.status as IssueStatus]}
                      {r.closurePending ? " · closure pending" : ""}
                    </div>
                  </td>
                  <td className={cn(s.cell, "max-w-[28rem]")}>{r.title}</td>
                  <td className={s.cell}>
                    {ISSUE_SOURCE_LABELS[r.source as IssueSource] ?? r.source}
                  </td>
                  <td className={s.cell}>
                    <span className={s.severityTag(r.severity)}>
                      {SEVERITY_LABEL[r.severity] ?? r.severity}
                    </span>
                  </td>
                  <td className={s.cell}>
                    {r.ownerName ?? <span className={s.muted}>Unowned</span>}
                  </td>
                  <td className={cn(s.cell, "whitespace-nowrap")}>
                    {r.dueDate ? formatDate(r.dueDate) : "—"}
                  </td>
                  <td className={cn(s.cell, "text-right")}>
                    {r.overdueDays > 0 ? (
                      <span className="text-[color:hsl(var(--destructive))]">
                        {r.overdueDays} d
                      </span>
                    ) : (
                      <span className={s.muted}>—</span>
                    )}
                  </td>
                  <td className={cn(s.cell, "text-right")}>
                    {r.completionPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
