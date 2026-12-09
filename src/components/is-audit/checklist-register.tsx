"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import type { ChecklistDetail } from "@/data-access/is-audit";
import {
  CATEGORY_LABELS,
  isException,
  type ChecklistItem,
  type ChecklistResponse,
} from "@/lib/is-checklist-engine";
import {
  completeChecklist,
  raiseObservationFromItem,
  saveChecklistResponse,
} from "@/actions/is-audit/checklists";
import {
  CELL,
  FIELD_INPUT,
  LINK_BUTTON,
  MUTED,
  PRIMARY_BUTTON,
  Tag,
  formatDay,
  formatPercent,
  useStatusLine,
} from "./shared";

const RESPONSE_OPTIONS: Array<{ value: ChecklistResponse; label: string }> = [
  { value: "COMPLIANT", label: "Compliant" },
  { value: "PARTIAL", label: "Partial" },
  { value: "NON_COMPLIANT", label: "Non-compliant" },
  { value: "NOT_APPLICABLE", label: "N/A" },
];

type RowDraft = {
  response: ChecklistResponse | null;
  evidence: string;
  remarks: string;
};

function draftOf(item: ChecklistItem): RowDraft {
  return {
    response: item.response,
    evidence: item.evidence ?? "",
    remarks: item.remarks ?? "",
  };
}

function stateWord(item: ChecklistItem, draft: RowDraft) {
  const dirty =
    draft.response !== item.response ||
    draft.evidence !== (item.evidence ?? "") ||
    draft.remarks !== (item.remarks ?? "");
  if (item.observationId) return { text: "Observation raised", tone: MUTED };
  if (
    dirty &&
    draft.response &&
    draft.response !== "COMPLIANT" &&
    !draft.remarks.trim()
  )
    return { text: "Remarks due", tone: "text-[color:hsl(var(--warning))]" };
  if (dirty && draft.response === "COMPLIANT" && !draft.evidence.trim())
    return { text: "Evidence due", tone: "text-[color:hsl(var(--warning))]" };
  if (dirty)
    return { text: "Not saved", tone: "text-[color:hsl(var(--destructive))]" };
  switch (item.response) {
    case "COMPLIANT":
      return { text: "Compliant", tone: "text-[color:hsl(var(--success))]" };
    case "PARTIAL":
      return { text: "Partial", tone: "text-[color:hsl(var(--warning))]" };
    case "NON_COMPLIANT":
      return {
        text: "Non-compliant",
        tone: "text-[color:hsl(var(--destructive))]",
      };
    case "NOT_APPLICABLE":
      return { text: "Not applicable", tone: MUTED };
    default:
      return { text: "Unanswered", tone: MUTED };
  }
}

export function ChecklistRegister({
  checklist,
  canManage,
  canRaise,
}: {
  checklist: ChecklistDetail;
  canManage: boolean;
  canRaise: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const editable = canManage && !checklist.completedAt;
  const [drafts, setDrafts] = React.useState<Record<string, RowDraft>>(() =>
    Object.fromEntries(checklist.items.map((i) => [i.code, draftOf(i)])),
  );
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<"all" | "open" | "exceptions">(
    "all",
  );

  // Server data wins after a refresh (adjust state while rendering rather
  // than in an effect: https://react.dev/learn/you-might-not-need-an-effect).
  const [seenItems, setSeenItems] = React.useState(checklist.items);
  if (seenItems !== checklist.items) {
    setSeenItems(checklist.items);
    setDrafts(
      Object.fromEntries(checklist.items.map((i) => [i.code, draftOf(i)])),
    );
  }

  const setDraft = (code: string, patch: Partial<RowDraft>) =>
    setDrafts((d) => ({ ...d, [code]: { ...d[code], ...patch } }));

  async function save(item: ChecklistItem) {
    const draft = drafts[item.code];
    if (!draft.response) return;
    setBusy(item.code);
    const result = await saveChecklistResponse({
      checklistId: checklist.id,
      code: item.code,
      response: draft.response,
      evidence: draft.evidence,
      remarks: draft.remarks,
    });
    setBusy(null);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(`Saved ${item.code}.`);
    router.refresh();
  }

  async function raise(item: ChecklistItem) {
    setBusy(item.code);
    const result = await raiseObservationFromItem({
      checklistId: checklist.id,
      code: item.code,
    });
    setBusy(null);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(`Observation raised from ${item.code}.`);
    router.refresh();
  }

  async function complete() {
    setBusy("__complete");
    const result = await completeChecklist(checklist.id);
    setBusy(null);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(
      `Completed: ${result.data.overallRating.replace(/_/g, " ").toLowerCase()}.`,
    );
    router.refresh();
  }

  const { summary } = checklist;
  const items = checklist.items.filter((i) =>
    filter === "open"
      ? i.response === null
      : filter === "exceptions"
        ? isException(i.response)
        : true,
  );

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 border-b border-[color:hsl(var(--foreground))] bg-[color:hsl(var(--background))] pt-2 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px]">
            <span className={MUTED}>
              {CATEGORY_LABELS[checklist.category] ?? checklist.category}
              {checklist.templateCode
                ? ` · ${checklist.templateCode} v${checklist.templateVersion}`
                : ""}
              {" · "}
            </span>
            {summary.answered} of {summary.total} answered ·{" "}
            {summary.exceptions} exceptions · compliance{" "}
            {formatPercent(summary.complianceRate)}
          </p>
          <div className="flex items-center gap-3">
            <label htmlFor="cl-filter" className="text-[13px]">
              Show
            </label>
            <select
              id="cl-filter"
              className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1 text-[13px]"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
            >
              <option value="all">All controls</option>
              <option value="open">Unanswered</option>
              <option value="exceptions">Exceptions</option>
            </select>
            {checklist.completedAt ? (
              <span className="text-[13px]">
                {checklist.overallRating && (
                  <Tag value={checklist.overallRating} />
                )}{" "}
                <span className={MUTED}>
                  completed {formatDay(checklist.completedAt)}
                </span>
              </span>
            ) : (
              editable && (
                <button
                  type="button"
                  className={PRIMARY_BUTTON}
                  disabled={summary.unanswered > 0 || busy !== null}
                  title={
                    summary.unanswered > 0
                      ? "Answer every control first"
                      : undefined
                  }
                  onClick={() => void complete()}
                >
                  Complete checklist
                </button>
              )
            )}
          </div>
        </div>
      </div>

      <ol className="border-collapse">
        {items.map((item) => {
          const draft = drafts[item.code] ?? draftOf(item);
          const word = stateWord(item, draft);
          const groupName = `resp-${item.code}`;
          return (
            <li
              key={item.code}
              className="grid grid-cols-1 gap-3 border-b border-[color:hsl(var(--border))] py-3 md:grid-cols-[110px_1fr_320px]"
            >
              <div className={CELL}>
                <div className="text-[13px]">{item.code}</div>
                <div
                  className={cn(
                    "text-[11px] tracking-[0.06em] uppercase",
                    word.tone,
                  )}
                  aria-live="polite"
                >
                  {word.text}
                </div>
              </div>
              <div>
                <p className="text-[16px]">{item.question}</p>
                <p className={`mt-1 text-[12.5px] ${MUTED}`}>
                  {item.area} <Tag value={item.riskLevel} />
                </p>
                {item.observationId && (
                  <Link
                    href={`/findings/${item.observationId}`}
                    className="mt-1 inline-block text-[13px] text-[color:hsl(var(--primary))] underline"
                  >
                    Open observation
                  </Link>
                )}
              </div>
              <div className="space-y-2">
                <div
                  role="radiogroup"
                  aria-label={`${item.code} response`}
                  className="flex flex-wrap gap-x-3 gap-y-1"
                >
                  {RESPONSE_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className="flex min-h-[44px] items-center gap-1.5 text-[13px]"
                    >
                      <input
                        type="radio"
                        name={groupName}
                        value={opt.value}
                        checked={draft.response === opt.value}
                        disabled={!editable}
                        onChange={() =>
                          setDraft(item.code, { response: opt.value })
                        }
                        aria-label={`${opt.label}, ${item.code}`}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
                <label className="block text-[12.5px]">
                  <span className={MUTED}>Evidence seen</span>
                  <input
                    className={FIELD_INPUT}
                    value={draft.evidence}
                    disabled={!editable}
                    onChange={(e) =>
                      setDraft(item.code, { evidence: e.target.value })
                    }
                  />
                </label>
                <label className="block text-[12.5px]">
                  <span className={MUTED}>
                    Remarks
                    {draft.response && draft.response !== "COMPLIANT"
                      ? " (required)"
                      : ""}
                  </span>
                  <textarea
                    rows={2}
                    className={cn(
                      FIELD_INPUT,
                      draft.response &&
                        draft.response !== "COMPLIANT" &&
                        !draft.remarks.trim() &&
                        "border-l-2 border-l-[color:hsl(var(--warning))]",
                    )}
                    value={draft.remarks}
                    disabled={!editable}
                    onChange={(e) =>
                      setDraft(item.code, { remarks: e.target.value })
                    }
                  />
                </label>
                {canManage && (
                  <div className="flex gap-4">
                    {editable && (
                      <button
                        type="button"
                        className={LINK_BUTTON}
                        disabled={!draft.response || busy !== null}
                        onClick={() => void save(item)}
                      >
                        {busy === item.code ? "Saving…" : "Save"}
                      </button>
                    )}
                    {canRaise &&
                      isException(item.response) &&
                      !item.observationId && (
                        <button
                          type="button"
                          className={LINK_BUTTON}
                          disabled={busy !== null}
                          onClick={() => void raise(item)}
                        >
                          Raise observation
                        </button>
                      )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {items.length === 0 && (
        <p className={`text-[13px] ${MUTED}`}>
          Nothing to show for this filter.
        </p>
      )}
      {status.node}
    </div>
  );
}
