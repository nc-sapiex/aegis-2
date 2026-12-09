"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { formatAmount } from "@/lib/format-amount";
import {
  ENTRY_STATUS_LABELS,
  MIN_EXCEPTION_REMARKS,
  scopeAreaLabel,
  type EntryStatus,
} from "@/lib/concurrent-audit-engine";
import {
  linkConcurrentEntry,
  markRemainingSatisfactory,
  saveConcurrentEntry,
  submitConcurrentPeriod,
} from "@/actions/concurrent-audit/workbench";
import type { LinkSuggestionView } from "@/actions/concurrent-audit/schemas";
import { formatTimestamp } from "./format";

export interface WorkbenchTemplate {
  id: string;
  scopeArea: string;
  name: string;
  description: string | null;
  checkpoints: { code: string; text: string }[];
}

export interface WorkbenchEntryProp {
  id: string;
  templateId: string;
  checkpointCode: string;
  status: EntryStatus;
  amount: number | null;
  remarks: string | null;
  escalatedAt: string | null;
  linkedObservationTitle: string | null;
}

interface RowState {
  entryId: string | null;
  status: EntryStatus | null;
  amount: number | null;
  remarks: string;
  escalatedAt: string | null;
  linkedTitle: string | null;
  suggestions: LinkSuggestionView[];
  error: string | null;
  saving: boolean;
}

interface Draft {
  key: string;
  status: Exclude<EntryStatus, "SATISFACTORY">;
  amount: string;
  remarks: string;
}

const STATUSES: EntryStatus[] = [
  "SATISFACTORY",
  "EXCEPTION",
  "SERIOUS_IRREGULARITY",
];

const keyOf = (templateId: string, code: string) => `${templateId}:${code}`;

function initialRows(
  templates: WorkbenchTemplate[],
  entries: WorkbenchEntryProp[],
): Record<string, RowState> {
  const byKey = new Map(
    entries.map((e) => [keyOf(e.templateId, e.checkpointCode), e]),
  );
  const rows: Record<string, RowState> = {};
  for (const t of templates) {
    for (const c of t.checkpoints) {
      const k = keyOf(t.id, c.code);
      const e = byKey.get(k);
      rows[k] = {
        entryId: e?.id ?? null,
        status: e?.status ?? null,
        amount: e?.amount ?? null,
        remarks: e?.remarks ?? "",
        escalatedAt: e?.escalatedAt ?? null,
        linkedTitle: e?.linkedObservationTitle ?? null,
        suggestions: [],
        error: null,
        saving: false,
      };
    }
  }
  return rows;
}

function stateWord(row: RowState, draft: Draft | null) {
  if (row.error) return { text: "Not saved · Retry", tone: "destructive" };
  if (draft && draft.remarks.trim().length < MIN_EXCEPTION_REMARKS)
    return { text: "Remarks due", tone: "warning" };
  if (row.status === "SERIOUS_IRREGULARITY")
    return {
      text: row.escalatedAt
        ? `Serious irregularity · escalated ${formatTimestamp(row.escalatedAt)}`
        : "Serious irregularity",
      tone: "destructive",
    };
  if (row.status === "EXCEPTION")
    return { text: "Exception", tone: "destructive" };
  if (row.status === "SATISFACTORY")
    return { text: "Satisfactory", tone: "success" };
  return { text: "Not checked", tone: "muted" };
}

const TONE: Record<string, string> = {
  destructive: "text-[color:var(--destructive)]",
  warning: "text-[color:var(--warning)]",
  success: "text-[color:var(--success)]",
  muted: "text-[color:var(--muted-foreground)]",
};

export function Workbench({
  assignmentId,
  periodStart,
  readOnly,
  templates,
  entries,
}: {
  assignmentId: string;
  periodStart: string;
  readOnly: boolean;
  templates: WorkbenchTemplate[];
  entries: WorkbenchEntryProp[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(() => initialRows(templates, entries));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const amountRef = useRef<HTMLInputElement>(null);

  // Server data changes (bulk mark, submit, period switch) replace local
  // state: the "adjust state while rendering" pattern, not an effect.
  const [source, setSource] = useState({ templates, entries });
  if (source.templates !== templates || source.entries !== entries) {
    setSource({ templates, entries });
    setRows(initialRows(templates, entries));
    setDraft(null);
  }

  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 2400);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => {
    if (draft) amountRef.current?.focus();
  }, [draft?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const order = useMemo(
    () =>
      templates.flatMap((t) => t.checkpoints.map((c) => keyOf(t.id, c.code))),
    [templates],
  );

  const counts = useMemo(() => {
    const all = Object.values(rows);
    return {
      total: all.length,
      entered: all.filter((r) => r.status !== null).length,
      exceptions: all.filter((r) => r.status === "EXCEPTION").length,
      serious: all.filter((r) => r.status === "SERIOUS_IRREGULARITY").length,
    };
  }, [rows]);

  const patch = (k: string, p: Partial<RowState>) =>
    setRows((prev) => ({ ...prev, [k]: { ...prev[k], ...p } }));

  const focusRow = (k: string | undefined) => {
    if (k) rowRefs.current.get(k)?.focus();
  };

  const save = useCallback(
    async (
      k: string,
      templateId: string,
      code: string,
      next: EntryStatus,
      amount: number | null,
      remarks: string | null,
    ) => {
      patch(k, { saving: true, error: null });
      const res = await saveConcurrentEntry({
        assignmentId,
        periodStart,
        templateId,
        checkpointCode: code,
        status: next,
        amount,
        remarks,
      });
      if (!res.success) {
        patch(k, { saving: false, error: res.error });
        setStatus(res.error);
        return false;
      }
      patch(k, {
        saving: false,
        entryId: res.data.entryId,
        status: next,
        amount,
        remarks: remarks ?? "",
        suggestions: res.data.suggestions,
        escalatedAt: res.data.escalated
          ? new Date().toISOString()
          : (rows[k]?.escalatedAt ?? null),
        linkedTitle:
          next === "SATISFACTORY" ? null : (rows[k]?.linkedTitle ?? null),
      });
      setStatus(
        res.data.escalated
          ? `Saved ${code} · escalated to the CAE and audit managers`
          : `Saved ${code}`,
      );
      return true;
    },
    [assignmentId, periodStart, rows],
  );

  const locked = (k: string) => readOnly || rows[k]?.escalatedAt !== null;

  const choose = async (
    k: string,
    templateId: string,
    code: string,
    next: EntryStatus,
  ) => {
    if (locked(k)) return;
    if (next === "SATISFACTORY") {
      setDraft(null);
      const ok = await save(k, templateId, code, "SATISFACTORY", null, null);
      if (ok) focusRow(order[order.indexOf(k) + 1]);
      return;
    }
    const row = rows[k];
    setDraft({
      key: k,
      status: next,
      amount: row.amount !== null ? String(row.amount) : "",
      remarks: row.remarks,
    });
  };

  const saveDraft = async (templateId: string, code: string) => {
    if (!draft) return;
    const amountText = draft.amount.replace(/[,₹\s]/g, "");
    const amount = amountText === "" ? null : Number(amountText);
    if (amount !== null && Number.isNaN(amount)) {
      setStatus("Amount must be a number");
      return;
    }
    const k = draft.key;
    const ok = await save(
      k,
      templateId,
      code,
      draft.status,
      amount,
      draft.remarks,
    );
    if (ok) {
      setDraft(null);
      focusRow(k);
    }
  };

  const onRowKey = (
    e: React.KeyboardEvent<HTMLDivElement>,
    k: string,
    templateId: string,
    code: string,
  ) => {
    if (e.target !== e.currentTarget) return;
    const i = order.indexOf(k);
    switch (e.key) {
      case "ArrowDown":
      case "j":
        e.preventDefault();
        focusRow(order[i + 1]);
        break;
      case "ArrowUp":
      case "k":
        e.preventDefault();
        focusRow(order[i - 1]);
        break;
      case "1":
      case "p":
        e.preventDefault();
        void choose(k, templateId, code, "SATISFACTORY");
        break;
      case "2":
      case "e":
        e.preventDefault();
        void choose(k, templateId, code, "EXCEPTION");
        break;
      case "3":
      case "s":
        e.preventDefault();
        void choose(k, templateId, code, "SERIOUS_IRREGULARITY");
        break;
    }
  };

  const onBandKey = (
    e: React.KeyboardEvent<HTMLDivElement>,
    templateId: string,
    code: string,
  ) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void saveDraft(templateId, code);
    } else if (e.key === "Escape") {
      e.preventDefault();
      const k = draft?.key;
      setDraft(null);
      focusRow(k);
    }
  };

  const link = async (k: string, s: LinkSuggestionView | null) => {
    const row = rows[k];
    if (!row.entryId) return;
    const res = await linkConcurrentEntry({
      entryId: row.entryId,
      observationId: s?.observationId ?? null,
    });
    if (!res.success) {
      setStatus(res.error);
      return;
    }
    patch(k, { linkedTitle: s?.title ?? null, suggestions: [] });
    setStatus(s ? "Linked to the RBIA observation" : "Link removed");
  };

  const bulk = async (kind: "mark" | "submit") => {
    setBusy(true);
    const res =
      kind === "mark"
        ? await markRemainingSatisfactory({ assignmentId, periodStart })
        : await submitConcurrentPeriod({ assignmentId, periodStart });
    setBusy(false);
    if (!res.success) {
      setStatus(res.error);
      return;
    }
    setStatus(
      kind === "mark"
        ? `Marked ${(res.data as { created: number }).created} satisfactory`
        : "Period submitted",
    );
    router.refresh();
  };

  const remaining = counts.total - counts.entered;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--foreground)] pb-2">
        <p className="text-[13px] text-[color:var(--muted-foreground)] tabular-nums">
          {counts.entered} of {counts.total} checked · {counts.exceptions}{" "}
          exception{counts.exceptions === 1 ? "" : "s"} · {counts.serious}{" "}
          serious
        </p>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || remaining === 0}
              onClick={() => void bulk("mark")}
              className="rounded-[2px] border border-[color:var(--border-strong)] px-3 py-1.5 text-[13px] disabled:opacity-50"
            >
              Mark remaining satisfactory ({remaining})
            </button>
            <button
              type="button"
              disabled={busy || remaining > 0}
              onClick={() => void bulk("submit")}
              className="rounded-[2px] border border-[color:var(--primary)] bg-[color:var(--primary)] px-3 py-1.5 text-[13px] text-[color:var(--primary-foreground)] disabled:opacity-50"
            >
              Submit period
            </button>
          </div>
        )}
      </div>

      {!readOnly && (
        <p className="text-[12.5px] text-[color:var(--muted-foreground)]">
          Keys on a row: ↑ ↓ move · 1 satisfactory · 2 exception · 3 serious
          irregularity · in the detail band Ctrl+Enter saves, Esc cancels.
        </p>
      )}

      {templates.length === 0 && (
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          No scope templates are attached to this assignment.
        </p>
      )}

      {templates.map((t) => (
        <section key={t.id} aria-labelledby={`tpl-${t.id}`}>
          <header className="sticky top-0 z-10 border-b border-[color:var(--foreground)] bg-[color:var(--background)] py-2">
            <h2 id={`tpl-${t.id}`} className="text-[17px] font-semibold">
              {scopeAreaLabel(t.scopeArea)}
              <span className="ml-2 text-[12.5px] font-normal text-[color:var(--muted-foreground)]">
                {t.name}
              </span>
            </h2>
            {t.description && (
              <p className="text-[12.5px] text-[color:var(--muted-foreground)]">
                {t.description}
              </p>
            )}
            <div
              aria-hidden
              className="mt-1 grid grid-cols-[5.5rem_1fr_auto] gap-4 text-[12px] text-[color:var(--muted-foreground)]"
            >
              <span>Code</span>
              <span>Checkpoint</span>
              <span className="grid grid-cols-3 gap-1 text-center">
                <span className="w-11">Pass</span>
                <span className="w-11">Exc.</span>
                <span className="w-11">Serious</span>
              </span>
            </div>
          </header>

          {t.checkpoints.map((c) => {
            const k = keyOf(t.id, c.code);
            const row = rows[k];
            const rowDraft = draft?.key === k ? draft : null;
            const word = stateWord(row, rowDraft);
            const shown = rowDraft?.status ?? row.status;
            const isLocked = locked(k);
            return (
              <div
                key={k}
                className="border-b border-[color:var(--border)]"
                data-testid={`checkpoint-${c.code}`}
              >
                <div
                  ref={(el) => {
                    if (el) rowRefs.current.set(k, el);
                    else rowRefs.current.delete(k);
                  }}
                  tabIndex={0}
                  onKeyDown={(e) => onRowKey(e, k, t.id, c.code)}
                  aria-label={`${c.code}, ${c.text}, ${word.text}`}
                  className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-4 px-1.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]"
                >
                  <div>
                    <div className="text-[13px] font-medium tabular-nums">
                      {c.code}
                    </div>
                    <span
                      aria-live="polite"
                      className={cn(
                        "text-[11px] tracking-wide uppercase",
                        TONE[word.tone],
                      )}
                    >
                      {row.saving ? "Saving" : word.text}
                    </span>
                  </div>
                  <div>
                    <div className="text-[16px]">{c.text}</div>
                    {(row.amount !== null || (row.remarks && !rowDraft)) &&
                      row.status !== "SATISFACTORY" && (
                        <div className="text-[12.5px] text-[color:var(--muted-foreground)]">
                          {row.amount !== null && (
                            <span className="tabular-nums">
                              {formatAmount(row.amount)}
                            </span>
                          )}
                          {row.amount !== null && row.remarks && " · "}
                          {!rowDraft && row.remarks}
                        </div>
                      )}
                    {row.linkedTitle && (
                      <div className="text-[12.5px] text-[color:var(--muted-foreground)]">
                        Repeat of RBIA observation: {row.linkedTitle}
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => void link(k, null)}
                            className="ml-2 text-[color:var(--primary)] underline"
                          >
                            Remove link
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={`${c.code} result`}
                    className="grid grid-cols-3 gap-1"
                  >
                    {STATUSES.map((s) => {
                      const selected = shown === s;
                      return (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`${ENTRY_STATUS_LABELS[s]}, ${c.code}`}
                          disabled={isLocked || row.saving}
                          tabIndex={-1}
                          onClick={() => void choose(k, t.id, c.code, s)}
                          className="flex h-11 w-11 items-center justify-center disabled:cursor-not-allowed"
                        >
                          <span
                            className={cn(
                              "block h-[22px] w-[22px] rounded-full border border-[color:var(--border-strong)]",
                              selected &&
                                s === "SATISFACTORY" &&
                                "border-[color:var(--primary)] bg-[color:var(--primary)]",
                              selected &&
                                s !== "SATISFACTORY" &&
                                "border-[color:var(--destructive)] bg-[color:var(--destructive)]",
                              s === "SERIOUS_IRREGULARITY" && "border-2",
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {rowDraft && (
                  <div
                    data-detail-band
                    onKeyDown={(e) => onBandKey(e, t.id, c.code)}
                    className="grid gap-2 border-t border-[color:var(--border)] px-1.5 py-2 md:grid-cols-[12rem_1fr_auto]"
                  >
                    <label className="grid gap-1 text-[12.5px] text-[color:var(--muted-foreground)]">
                      Amount involved (₹) · optional
                      <input
                        ref={amountRef}
                        inputMode="decimal"
                        value={rowDraft.amount}
                        onChange={(e) =>
                          setDraft({ ...rowDraft, amount: e.target.value })
                        }
                        className="rounded-[2px] border border-[color:var(--border-strong)] px-2 py-1.5 text-[14px] text-[color:var(--foreground)] tabular-nums"
                      />
                    </label>
                    <label
                      className={cn(
                        "grid gap-1 pl-2 text-[12.5px] text-[color:var(--muted-foreground)]",
                        rowDraft.remarks.trim().length <
                          MIN_EXCEPTION_REMARKS &&
                          "border-l-2 border-[color:var(--warning)]",
                      )}
                    >
                      Remarks · required
                      <textarea
                        value={rowDraft.remarks}
                        maxLength={4000}
                        rows={2}
                        onChange={(e) =>
                          setDraft({ ...rowDraft, remarks: e.target.value })
                        }
                        className="rounded-[2px] border border-[color:var(--border-strong)] px-2 py-1.5 text-[14px] text-[color:var(--foreground)]"
                      />
                    </label>
                    <div className="flex flex-col items-start justify-end gap-1">
                      {rowDraft.status === "SERIOUS_IRREGULARITY" && (
                        <span className="text-[12.5px] text-[color:var(--destructive)]">
                          Saving notifies the CAE and audit managers now.
                        </span>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={row.saving}
                          onClick={() => void saveDraft(t.id, c.code)}
                          className={cn(
                            "rounded-[2px] border px-3 py-1.5 text-[13px]",
                            rowDraft.status === "SERIOUS_IRREGULARITY"
                              ? "border-[color:var(--destructive)] text-[color:var(--destructive)]"
                              : "border-[color:var(--primary)] text-[color:var(--primary)]",
                          )}
                        >
                          {rowDraft.status === "SERIOUS_IRREGULARITY"
                            ? "Save and escalate"
                            : "Save exception"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(null);
                            focusRow(k);
                          }}
                          className="text-[13px] text-[color:var(--muted-foreground)] underline"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {row.suggestions.length > 0 && !row.linkedTitle && (
                  <div className="border-t border-[color:var(--border)] px-1.5 py-2 text-[13px]">
                    <p className="text-[12.5px] text-[color:var(--muted-foreground)]">
                      This may repeat an open RBIA observation for the branch.
                      Link it instead of raising a duplicate.
                    </p>
                    <ul className="mt-1 space-y-1">
                      {row.suggestions.map((s) => (
                        <li
                          key={s.observationId}
                          className="flex flex-wrap items-baseline gap-2"
                        >
                          <Link
                            href={`/findings/${s.observationId}`}
                            className="text-[color:var(--primary)] underline"
                          >
                            {s.title}
                          </Link>
                          <span className="text-[12.5px] text-[color:var(--muted-foreground)]">
                            {s.reasons.join(" · ")}
                          </span>
                          <button
                            type="button"
                            onClick={() => void link(k, s)}
                            className="rounded-[2px] border border-[color:var(--border-strong)] px-2 py-0.5 text-[12.5px]"
                          >
                            Link
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => patch(k, { suggestions: [] })}
                      className="mt-1 text-[12.5px] text-[color:var(--muted-foreground)] underline"
                    >
                      Not a repeat
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}

      {status && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-50 rounded-[2px] border border-[color:var(--foreground)] bg-[color:var(--background)] px-3 py-1.5 text-[13px]"
        >
          {status}
        </div>
      )}
    </div>
  );
}
