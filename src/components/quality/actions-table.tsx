"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn, formatDate } from "@/lib/utils";
import { updateQaActionStatus } from "@/actions/quality/update-action-status";
import {
  QA_ACTION_STATUS_LABELS,
  QA_ACTION_STATUSES,
  canTransitionAction,
  isActionOverdue,
  type QaActionStatus,
} from "@/lib/qa-assessment-engine";
import { useStatusLine } from "./status-line";
import { q } from "./styles";

export interface ActionRowView {
  id: string;
  cycleId: string;
  cycleTitle: string;
  criterionCode: string | null;
  title: string;
  ownerId: string;
  ownerName: string;
  /** ISO date string; Dates do not cross the server/client boundary as Dates. */
  targetDate: string;
  status: QaActionStatus;
  closureNote: string | null;
}

function ActionStatusControl({
  action,
  onStatus,
}: {
  action: ActionRowView;
  onStatus: (text: string, tone?: "ok" | "error") => void;
}) {
  const router = useRouter();
  const options = QA_ACTION_STATUSES.filter((s) =>
    canTransitionAction(action.status, s),
  );
  const [next, setNext] = React.useState<QaActionStatus | "">("");
  const [note, setNote] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const needsNote = next === "COMPLETED" || next === "CANCELLED";

  async function save() {
    if (!next) return;
    setPending(true);
    const result = await updateQaActionStatus({
      actionId: action.id,
      status: next,
      closureNote: needsNote ? note : undefined,
    });
    setPending(false);
    if (!result.success) {
      onStatus(result.error, "error");
      return;
    }
    onStatus(`Saved: ${QA_ACTION_STATUS_LABELS[next]}.`);
    setNext("");
    setNote("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <select
          aria-label={`Change status of ${action.title}`}
          className={q.control}
          value={next}
          onChange={(e) => setNext(e.target.value as QaActionStatus | "")}
        >
          <option value="">Move to…</option>
          {options.map((s) => (
            <option key={s} value={s}>
              {QA_ACTION_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={q.button}
          disabled={!next || pending || (needsNote && !note.trim())}
          onClick={save}
        >
          Save
        </button>
      </div>
      {needsNote && (
        <label className="flex flex-col gap-1">
          <span className={q.label}>
            {next === "COMPLETED" ? "What was done" : "Why it is cancelled"}
          </span>
          <textarea
            className={cn(q.control, "min-h-[56px]")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={4000}
          />
        </label>
      )}
    </div>
  );
}

export function ActionsTable({
  actions,
  asOf,
  currentUserId,
  canManage,
  showCycle,
}: {
  actions: ActionRowView[];
  /** ISO date the page was rendered for, so overdue state matches the server. */
  asOf: string;
  currentUserId: string;
  canManage: boolean;
  showCycle: boolean;
}) {
  const { show, node } = useStatusLine();
  if (actions.length === 0) {
    return (
      <p className={cn("text-[13px]", q.muted)}>
        No improvement actions raised yet.
      </p>
    );
  }
  const today = new Date(asOf);
  return (
    <>
      <table className="w-full border-collapse tabular-nums">
        <thead>
          <tr>
            <th className={q.th}>Action</th>
            <th className={q.th}>Criterion</th>
            <th className={q.th}>Owner</th>
            <th className={q.th}>Target</th>
            <th className={q.th}>Status</th>
            <th className={q.th}>
              <span className="sr-only">Update</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {actions.map((a) => {
            const overdue = isActionOverdue(
              { status: a.status, targetDate: new Date(a.targetDate) },
              today,
            );
            const canUpdate = canManage || a.ownerId === currentUserId;
            return (
              <tr key={a.id}>
                <td className={q.td}>
                  <div className="text-[14px]">{a.title}</div>
                  {showCycle && (
                    <Link
                      href={`/quality/cycles/${a.cycleId}`}
                      className={q.link}
                    >
                      {a.cycleTitle}
                    </Link>
                  )}
                  {a.closureNote && (
                    <div className={cn("text-[12.5px]", q.muted)}>
                      {a.closureNote}
                    </div>
                  )}
                </td>
                <td className={cn(q.td, q.muted)}>{a.criterionCode ?? "—"}</td>
                <td className={q.td}>{a.ownerName}</td>
                <td className={q.td}>{formatDate(a.targetDate)}</td>
                <td className={q.td}>
                  <span
                    className={cn(
                      q.stateWord,
                      overdue
                        ? q.destructive
                        : a.status === "COMPLETED"
                          ? q.success
                          : q.muted,
                    )}
                  >
                    {overdue ? "Overdue" : QA_ACTION_STATUS_LABELS[a.status]}
                  </span>
                </td>
                <td className={q.td}>
                  {canUpdate && (
                    <ActionStatusControl action={a} onStatus={show} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {node}
    </>
  );
}
