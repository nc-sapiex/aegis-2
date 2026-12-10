"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { rateQaCriterion } from "@/actions/quality/rate-criterion";
import { createQaImprovementAction } from "@/actions/quality/create-action";
import {
  QA_RATINGS,
  QA_RATING_LABELS,
  isGap,
  validateRating,
  type QaRating,
} from "@/lib/qa-assessment-engine";
import { useStatusLine, type StatusTone } from "./status-line";
import { q } from "./styles";

export interface CriterionView {
  id: string;
  criterionCode: string;
  groupCode: string;
  groupTitle: string;
  text: string;
  rating: QaRating | null;
  evidence: string | null;
  remarks: string | null;
  ratedByName: string | null;
  /** Actions raised against this criterion (open + completed, not cancelled). */
  actionCount: number;
}

export interface GroupSummaryView {
  groupCode: string;
  groupTitle: string;
  total: number;
  rated: number;
  gaps: number;
  conformancePct: number | null;
}

type OnStatus = (text: string, tone?: StatusTone) => void;

function stateWord(c: CriterionView): { text: string; className: string } {
  if (c.rating === null) return { text: "Unrated", className: q.muted };
  if (c.rating === "CONFORMS")
    return { text: QA_RATING_LABELS.CONFORMS, className: q.success };
  if (c.rating === "NOT_APPLICABLE")
    return { text: QA_RATING_LABELS.NOT_APPLICABLE, className: q.muted };
  if (c.rating === "PARTIALLY_CONFORMS")
    return { text: QA_RATING_LABELS.PARTIALLY_CONFORMS, className: q.warning };
  return { text: QA_RATING_LABELS.DOES_NOT_CONFORM, className: q.destructive };
}

function RaiseActionForm({
  criterion,
  owners,
  onDone,
  onStatus,
}: {
  criterion: CriterionView;
  owners: { id: string; name: string }[];
  onDone: () => void;
  onStatus: OnStatus;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [ownerId, setOwnerId] = React.useState("");
  const [targetDate, setTargetDate] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const idBase = `raise-${criterion.id}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await createQaImprovementAction({
      assessmentId: criterion.id,
      title,
      ownerId,
      targetDate,
      description: description || undefined,
    });
    setPending(false);
    if (!result.success) {
      onStatus(result.error, "error");
      return;
    }
    onStatus("Action added.");
    onDone();
    router.refresh();
  }

  return (
    <form
      onSubmit={submit}
      className={cn("mt-3 grid gap-2 border-t pt-3 md:grid-cols-2", q.rule)}
    >
      <label
        className="flex flex-col gap-1 md:col-span-2"
        htmlFor={`${idBase}-title`}
      >
        <span className={q.label}>Improvement action</span>
        <input
          id={`${idBase}-title`}
          className={q.control}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={300}
        />
      </label>
      <label className="flex flex-col gap-1" htmlFor={`${idBase}-owner`}>
        <span className={q.label}>Owner</span>
        <select
          id={`${idBase}-owner`}
          className={q.control}
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
        >
          <option value="">Choose an owner</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1" htmlFor={`${idBase}-target`}>
        <span className={q.label}>Target date</span>
        <input
          id={`${idBase}-target`}
          type="date"
          className={q.control}
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
        />
      </label>
      <label
        className="flex flex-col gap-1 md:col-span-2"
        htmlFor={`${idBase}-desc`}
      >
        <span className={q.label}>Detail (optional)</span>
        <textarea
          id={`${idBase}-desc`}
          className={cn(q.control, "min-h-[56px]")}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
        />
      </label>
      <div className="flex gap-2 md:col-span-2">
        <button
          type="submit"
          className={q.primaryButton}
          disabled={pending || !title.trim() || !ownerId || !targetDate}
        >
          {pending ? "Adding…" : "Add action"}
        </button>
        <button type="button" className={q.button} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function CriterionRow({
  criterion,
  readOnly,
  canRaise,
  owners,
  onStatus,
}: {
  criterion: CriterionView;
  readOnly: boolean;
  canRaise: boolean;
  owners: { id: string; name: string }[];
  onStatus: OnStatus;
}) {
  const router = useRouter();
  const [rating, setRating] = React.useState<QaRating | null>(criterion.rating);
  const [evidence, setEvidence] = React.useState(criterion.evidence ?? "");
  const [remarks, setRemarks] = React.useState(criterion.remarks ?? "");
  const [pending, setPending] = React.useState(false);
  const [raising, setRaising] = React.useState(false);
  const word = stateWord(criterion);
  const dirty =
    rating !== criterion.rating ||
    evidence !== (criterion.evidence ?? "") ||
    remarks !== (criterion.remarks ?? "");
  const remarksRequired = rating !== null && rating !== "CONFORMS";

  async function save() {
    if (!rating) return;
    const valid = validateRating({ rating, evidence, remarks });
    if (!valid.ok) {
      onStatus(valid.error, "error");
      return;
    }
    setPending(true);
    const result = await rateQaCriterion({
      assessmentId: criterion.id,
      rating,
      evidence: evidence || undefined,
      remarks: remarks || undefined,
    });
    setPending(false);
    if (!result.success) {
      onStatus(result.error, "error");
      return;
    }
    onStatus(`Saved ${criterion.criterionCode}.`);
    router.refresh();
  }

  return (
    <li
      className={cn("border-b py-3", q.rule)}
      data-criterion={criterion.criterionCode}
    >
      <div className="grid gap-3 md:grid-cols-[120px_1fr]">
        <div>
          <div className="text-[13px] tabular-nums">
            {criterion.criterionCode}
          </div>
          <div className={cn(q.stateWord, word.className)}>{word.text}</div>
        </div>
        <div className="min-w-0">
          <p className="text-[16px]">{criterion.text}</p>
          {readOnly ? (
            <div className={cn("mt-1 space-y-1 text-[13px]", q.muted)}>
              {criterion.evidence && <p>Evidence: {criterion.evidence}</p>}
              {criterion.remarks && <p>Remarks: {criterion.remarks}</p>}
              {criterion.ratedByName && <p>Rated by {criterion.ratedByName}</p>}
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <div
                role="radiogroup"
                aria-label={`Rating for ${criterion.criterionCode}`}
                className="flex flex-wrap gap-x-4 gap-y-1"
              >
                {QA_RATINGS.map((r) => (
                  <label
                    key={r}
                    className="flex min-h-[44px] items-center gap-1.5 text-[13px]"
                  >
                    <input
                      type="radio"
                      name={`rating-${criterion.id}`}
                      value={r}
                      checked={rating === r}
                      onChange={() => setRating(r)}
                      aria-label={`${criterion.criterionCode}, ${QA_RATING_LABELS[r]}`}
                    />
                    {QA_RATING_LABELS[r]}
                  </label>
                ))}
              </div>
              <label className="flex flex-col gap-1">
                <span className={q.label}>Evidence examined</span>
                <textarea
                  className={cn(q.control, "min-h-[56px]")}
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                  maxLength={4000}
                />
              </label>
              <label
                className={cn(
                  "flex flex-col gap-1",
                  remarksRequired &&
                    !remarks.trim() &&
                    "border-l-2 border-[color:hsl(var(--warning))] pl-2",
                )}
              >
                <span className={q.label}>
                  Remarks{" "}
                  {remarksRequired && !remarks.trim() && (
                    <span className={q.warning}>Remarks due</span>
                  )}
                </span>
                <textarea
                  className={cn(q.control, "min-h-[56px]")}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  maxLength={4000}
                />
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className={q.button}
                  disabled={!rating || !dirty || pending}
                  onClick={save}
                >
                  {pending ? "Saving…" : "Save rating"}
                </button>
                {criterion.ratedByName && (
                  <span className={cn("text-[12.5px]", q.muted)}>
                    Rated by {criterion.ratedByName}
                  </span>
                )}
              </div>
            </div>
          )}
          {canRaise && isGap(criterion.rating) && !raising && (
            <button
              type="button"
              className={cn(q.link, "mt-2")}
              onClick={() => setRaising(true)}
            >
              Raise improvement action
              {criterion.actionCount > 0 &&
                ` (${criterion.actionCount} raised)`}
            </button>
          )}
          {raising && (
            <RaiseActionForm
              criterion={criterion}
              owners={owners}
              onDone={() => setRaising(false)}
              onStatus={onStatus}
            />
          )}
        </div>
      </div>
    </li>
  );
}

/** Criteria grouped by standard, each with its rating, evidence and remarks. */
export function CriterionRegister({
  groups,
  criteria,
  readOnly,
  canRaise,
  owners,
}: {
  groups: GroupSummaryView[];
  criteria: CriterionView[];
  readOnly: boolean;
  canRaise: boolean;
  owners: { id: string; name: string }[];
}) {
  const { show, node } = useStatusLine();
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g.groupCode} aria-labelledby={`group-${g.groupCode}`}>
          <div
            className={cn(
              "flex flex-wrap items-baseline justify-between gap-2 border-b pb-2",
              q.ink,
            )}
          >
            <h3
              id={`group-${g.groupCode}`}
              className="text-[17px] font-semibold"
            >
              {g.groupTitle}
            </h3>
            <span className={cn("text-[12.5px] tabular-nums", q.muted)}>
              {g.rated} of {g.total} rated · {g.gaps} gaps
              {g.conformancePct !== null &&
                ` · ${g.conformancePct}% conforming`}
            </span>
          </div>
          <ul>
            {criteria
              .filter((c) => c.groupCode === g.groupCode)
              .map((c) => (
                <CriterionRow
                  key={c.id}
                  criterion={c}
                  readOnly={readOnly}
                  canRaise={canRaise}
                  owners={owners}
                  onStatus={show}
                />
              ))}
          </ul>
        </section>
      ))}
      {node}
    </div>
  );
}
