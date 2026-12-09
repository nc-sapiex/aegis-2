"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { DataExceptionRow } from "@/data-access/continuous-auditing";
import {
  DATA_EXCEPTION_STATUSES,
  DATA_EXCEPTION_STATUS_LABEL,
  noteRequired,
  type DataExceptionStatus,
} from "@/lib/ca-exception-workflow";
import {
  addExceptionNote,
  assignExceptions,
  changeExceptionStatus,
} from "@/actions/continuous-auditing/triage";
import { escalateExceptions } from "@/actions/continuous-auditing/escalate";
import { formatDate } from "@/lib/utils";
import { formatAmount } from "@/lib/format-amount";
import { SeverityTag, SidePanel, StateWord, useStatusLine } from "./ca-ui";
import {
  BUTTON,
  CELL,
  FIELD_INPUT,
  FIELD_LABEL,
  HEADER_CELL,
  MUTED,
  PRIMARY_BUTTON,
} from "./ca-styles";

const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
const PERTAINS_TO = [
  ["FINANCE", "Finance"],
  ["OPERATIONS", "Operations"],
  ["LEGAL_RECOVERY", "Legal and recovery"],
  ["HR", "HR"],
  ["IT", "IT"],
] as const;
/** Statuses a person can pick in the bulk bar; ESCALATED comes from Escalate. */
const PICKABLE = DATA_EXCEPTION_STATUSES.filter((s) => s !== "ESCALATED");

export type ExceptionFilterValues = {
  status?: string;
  severity?: string;
  ruleId?: string;
  branchCode?: string;
  assigneeId?: string;
};

function detailValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (
    typeof value === "number" &&
    /amount|balance|sum|outstanding|limit|threshold|provision/i.test(key)
  ) {
    return formatAmount(value);
  }
  return String(value);
}

export function ExceptionRegister({
  rows,
  total,
  filters,
  rules,
  branchCodes,
  assignees,
  targets,
  canTriage,
  canEscalate,
}: {
  rows: DataExceptionRow[];
  total: number;
  filters: ExceptionFilterValues;
  rules: { id: string; code: string; name: string }[];
  branchCodes: string[];
  assignees: { id: string; name: string }[];
  targets: {
    modules: { id: string; name: string }[];
    engagements: { id: string; label: string }[];
  };
  canTriage: boolean;
  canEscalate: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const status = useStatusLine();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [bulkStatus, setBulkStatus] =
    React.useState<DataExceptionStatus>("UNDER_REVIEW");
  const [bulkNote, setBulkNote] = React.useState("");
  const [bulkAssignee, setBulkAssignee] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [escalating, setEscalating] = React.useState(false);

  function setFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`${pathname}?${params.toString()}`);
  }

  // Selection outlives a filter change only for rows still shown.
  const rowIds = new Set(rows.map((r) => r.id));
  const ids = [...selected].filter((id) => rowIds.has(id));
  const allSelected = rows.length > 0 && ids.length === rows.length;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run<T>(
    action: () => Promise<
      { success: true; data: T } | { success: false; error: string }
    >,
    ok: (data: T) => string,
  ) {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(ok(result.data));
    setBulkNote("");
    setSelected(new Set());
    router.refresh();
  }

  const selectedRows = rows.filter((r) => ids.includes(r.id));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <label className={FIELD_LABEL}>
          Status
          <select
            className={FIELD_INPUT}
            value={filters.status ?? ""}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {DATA_EXCEPTION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {DATA_EXCEPTION_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Severity
          <select
            className={FIELD_INPUT}
            value={filters.severity ?? ""}
            onChange={(e) => setFilter("severity", e.target.value)}
          >
            <option value="">All severities</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Rule
          <select
            className={FIELD_INPUT}
            value={filters.ruleId ?? ""}
            onChange={(e) => setFilter("rule", e.target.value)}
          >
            <option value="">All rules</option>
            {rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Branch
          <select
            className={FIELD_INPUT}
            value={filters.branchCode ?? ""}
            onChange={(e) => setFilter("branch", e.target.value)}
          >
            <option value="">All branches</option>
            {branchCodes.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Assignee
          <select
            className={FIELD_INPUT}
            value={filters.assigneeId ?? ""}
            onChange={(e) => setFilter("assignee", e.target.value)}
          >
            <option value="">Anyone</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {canTriage && (
        <div
          aria-label="Bulk actions"
          role="group"
          className="flex flex-wrap items-end gap-3 border-t border-b border-[color:hsl(var(--border))] py-3"
        >
          <span className={`text-[13px] tabular-nums ${MUTED}`}>
            {ids.length} selected
          </span>
          <label className={FIELD_LABEL}>
            Move to
            <select
              className={FIELD_INPUT}
              value={bulkStatus}
              onChange={(e) =>
                setBulkStatus(e.target.value as DataExceptionStatus)
              }
            >
              {PICKABLE.map((s) => (
                <option key={s} value={s}>
                  {DATA_EXCEPTION_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className={`${FIELD_LABEL} min-w-[220px] flex-1`}>
            Note{noteRequired(bulkStatus) ? " (required)" : ""}
            <input
              className={FIELD_INPUT}
              value={bulkNote}
              onChange={(e) => setBulkNote(e.target.value)}
              placeholder="Why, with the evidence seen"
            />
          </label>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={busy || ids.length === 0}
            onClick={() =>
              void run(
                () =>
                  changeExceptionStatus({
                    ids,
                    to: bulkStatus,
                    note: bulkNote || undefined,
                  }),
                (d) => {
                  return d.skipped.length
                    ? `Updated ${d.updated}; ${d.skipped.length} could not move.`
                    : `Updated ${d.updated}.`;
                },
              )
            }
          >
            Apply
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy || ids.length === 0 || !bulkNote.trim()}
            onClick={() =>
              void run(
                () => addExceptionNote({ ids, note: bulkNote }),
                () => "Note added.",
              )
            }
          >
            Add note only
          </button>
          <label className={FIELD_LABEL}>
            Assign to
            <select
              className={FIELD_INPUT}
              value={bulkAssignee}
              onChange={(e) => setBulkAssignee(e.target.value)}
            >
              <option value="">Unassigned</option>
              {assignees.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={BUTTON}
            disabled={busy || ids.length === 0}
            onClick={() =>
              void run(
                () =>
                  assignExceptions({ ids, assigneeId: bulkAssignee || null }),
                () => (bulkAssignee ? "Assigned." : "Unassigned."),
              )
            }
          >
            Assign
          </button>
          {canEscalate && (
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={busy || ids.length === 0}
              onClick={() => setEscalating(true)}
            >
              Escalate to observation
            </button>
          )}
        </div>
      )}

      <p className={`text-[12.5px] tabular-nums ${MUTED}`}>
        {total > rows.length
          ? `Showing the latest ${rows.length} of ${total} exceptions. Narrow the filters to see the rest.`
          : `${total} exception${total === 1 ? "" : "s"}.`}
      </p>

      <table className="w-full border-t border-[color:hsl(var(--foreground))]">
        <thead className="border-b border-[color:hsl(var(--foreground))]">
          <tr>
            {canTriage && (
              <th className={HEADER_CELL}>
                <input
                  type="checkbox"
                  aria-label="Select all shown exceptions"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(
                      allSelected ? new Set() : new Set(rows.map((r) => r.id)),
                    )
                  }
                />
              </th>
            )}
            <th className={HEADER_CELL}>Rule</th>
            <th className={HEADER_CELL}>Row</th>
            <th className={HEADER_CELL}>Branch</th>
            <th className={HEADER_CELL}>Severity</th>
            <th className={HEADER_CELL}>Status</th>
            <th className={HEADER_CELL}>Assignee</th>
            <th className={HEADER_CELL}>Detected</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={8} className={`${CELL} ${MUTED} py-6`}>
                No exceptions match these filters.
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <React.Fragment key={r.id}>
              <tr className="border-b border-[color:hsl(var(--border))]">
                {canTriage && (
                  <td className={CELL}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.ruleCode} ${r.rowRef}`}
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                    />
                  </td>
                )}
                <td className={CELL}>
                  <span className="tabular-nums">{r.ruleCode}</span>{" "}
                  {r.ruleName}
                </td>
                <td className={CELL}>
                  <button
                    type="button"
                    aria-expanded={expanded === r.id}
                    onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                    className="text-left text-[color:hsl(var(--primary))] tabular-nums underline"
                  >
                    {r.rowRef}
                  </button>
                </td>
                <td className={`${CELL} tabular-nums`}>
                  {r.branchCode ?? "—"}
                </td>
                <td className={CELL}>
                  <SeverityTag severity={r.severity} />
                </td>
                <td className={CELL}>
                  <StateWord
                    status={r.status}
                    label={DATA_EXCEPTION_STATUS_LABEL[r.status]}
                  />
                  {r.observationId && (
                    <Link
                      href={`/findings/${r.observationId}`}
                      className="ml-2 text-[12.5px] text-[color:hsl(var(--primary))] underline"
                    >
                      Observation
                    </Link>
                  )}
                </td>
                <td className={CELL}>{r.assigneeName ?? "—"}</td>
                <td className={`${CELL} tabular-nums`}>
                  {formatDate(r.detectedAt)}
                </td>
              </tr>
              {expanded === r.id && (
                <tr className="border-b border-[color:hsl(var(--border))]">
                  <td colSpan={8} className="px-2 pt-1 pb-3">
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] md:grid-cols-4">
                      {Object.entries(r.detail).map(([k, v]) => (
                        <div key={k}>
                          <dt className={`text-[12px] ${MUTED}`}>{k}</dt>
                          <dd className="tabular-nums">{detailValue(k, v)}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className={`mt-2 text-[12.5px] ${MUTED}`}>Notes</p>
                    <pre className="font-sans text-[13px] whitespace-pre-wrap">
                      {r.notes ?? "No notes yet."}
                    </pre>
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>

      {escalating && (
        <EscalatePanel
          selected={selectedRows}
          targets={targets}
          onClose={() => setEscalating(false)}
          onDone={(message, ok) => {
            status.show(message, ok ? "ok" : "error");
            if (ok) {
              setEscalating(false);
              setSelected(new Set());
              router.refresh();
            }
          }}
          submit={escalateExceptions}
        />
      )}

      {status.node}
    </div>
  );
}

function EscalatePanel({
  selected,
  targets,
  onClose,
  onDone,
  submit,
}: {
  selected: DataExceptionRow[];
  targets: {
    modules: { id: string; name: string }[];
    engagements: { id: string; label: string }[];
  };
  onClose: () => void;
  onDone: (message: string, ok: boolean) => void;
  submit: typeof escalateExceptions;
}) {
  const first = selected[0];
  const [moduleId, setModuleId] = React.useState("");
  const [engagementId, setEngagementId] = React.useState("");
  const [pertainsTo, setPertainsTo] = React.useState("OPERATIONS");
  const [title, setTitle] = React.useState(first ? first.ruleName : "");
  const [recommendation, setRecommendation] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const result = await submit({
      ids: selected.map((s) => s.id),
      moduleId,
      engagementId: engagementId || null,
      pertainsTo,
      title,
      recommendation,
    });
    setSaving(false);
    onDone(
      result.success
        ? `Drafted an observation from ${result.data.escalated} exception${result.data.escalated === 1 ? "" : "s"}.`
        : result.error,
      result.success,
    );
  }

  return (
    <SidePanel label="Escalate to observation" onClose={onClose}>
      <p className={`mt-1 text-[13px] ${MUTED}`}>
        {selected.length} exception{selected.length === 1 ? "" : "s"} become one
        draft observation at the highest selected severity. It then goes through
        review as usual.
      </p>
      <div className="mt-3 space-y-3">
        <label className={FIELD_LABEL}>
          Audit module
          <select
            className={FIELD_INPUT}
            value={moduleId}
            onChange={(e) => setModuleId(e.target.value)}
          >
            <option value="">Choose a module</option>
            {targets.modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Engagement (optional)
          <select
            className={FIELD_INPUT}
            value={engagementId}
            onChange={(e) => setEngagementId(e.target.value)}
          >
            <option value="">Not linked to an engagement</option>
            {targets.engagements.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Pertains to
          <select
            className={FIELD_INPUT}
            value={pertainsTo}
            onChange={(e) => setPertainsTo(e.target.value)}
          >
            {PERTAINS_TO.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Observation title
          <input
            className={FIELD_INPUT}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className={FIELD_LABEL}>
          Recommendation
          <textarea
            className={`${FIELD_INPUT} min-h-24 text-[16px]`}
            value={recommendation}
            onChange={(e) => setRecommendation(e.target.value)}
          />
        </label>
        <ul className={`text-[12.5px] ${MUTED}`}>
          {selected.slice(0, 8).map((s) => (
            <li key={s.id} className="tabular-nums">
              {s.ruleCode} · {s.rowRef}
            </li>
          ))}
          {selected.length > 8 && <li>+{selected.length - 8} more</li>}
        </ul>
        <button
          type="button"
          className={PRIMARY_BUTTON}
          disabled={
            saving ||
            !moduleId ||
            title.trim().length < 5 ||
            !recommendation.trim()
          }
          onClick={() => void save()}
        >
          {saving ? "Escalating…" : "Draft observation"}
        </button>
      </div>
    </SidePanel>
  );
}
