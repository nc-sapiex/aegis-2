"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { saveAtrDraft } from "@/actions/regulatory/observations";
import { transitionAtr } from "@/actions/regulatory/atr";
import { atrActionLabel, type AtrAction } from "@/lib/atr-state-machine";
import { cn } from "@/lib/utils";
import { StatusLine, useStatusLine } from "./status-line";
import {
  buttonPlain,
  buttonPrimary,
  destructiveInk,
  fieldInput,
  fieldLabel,
  muted,
} from "./ui";

export interface AtrFacts {
  preparedBy: string;
  approvedBy: string;
  approvedOn: string;
  submittedOn: string;
  submissionReference: string;
  acceptedOn: string;
  comments: string;
  reopenCount: number;
}

const NEEDS_COMMENT: AtrAction[] = ["return_to_draft", "reopen"];

export function AtrPanel({
  paraId,
  atrStatus,
  atrText,
  canEdit,
  actions,
  authority,
  facts,
}: {
  paraId: string;
  atrStatus: string;
  atrText: string;
  canEdit: boolean;
  actions: AtrAction[];
  authority: string;
  facts: AtrFacts;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const { status, show } = useStatusLine();
  const [text, setText] = React.useState(atrText);
  const [open, setOpen] = React.useState<AtrAction | null>(null);
  const [comment, setComment] = React.useState("");
  const [submissionDate, setSubmissionDate] = React.useState("");
  const [submissionReference, setSubmissionReference] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const dirty = text !== atrText;

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveAtrDraft({ id: paraId, atrText: text });
      if (!result.success) {
        setError(result.error);
        return;
      }
      show("Saved ATR draft.");
      router.refresh();
    });
  }

  function run(action: AtrAction) {
    setError(null);
    startTransition(async () => {
      if (dirty && canEdit) {
        const saved = await saveAtrDraft({ id: paraId, atrText: text });
        if (!saved.success) {
          setError(saved.error);
          return;
        }
      }
      const result = await transitionAtr({
        id: paraId,
        action,
        comment: comment || undefined,
        submissionDate: submissionDate || undefined,
        submissionReference: submissionReference || undefined,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setOpen(null);
      setComment("");
      show(`${atrActionLabel(action)}: done.`);
      router.refresh();
    });
  }

  function label(action: AtrAction) {
    if (action === "submit_to_authority")
      return `Record submission to ${authority}`;
    if (action === "reopen") return `Reopen on ${authority} comments`;
    if (action === "accept") return `Record acceptance by ${authority}`;
    return atrActionLabel(action);
  }

  return (
    <section
      aria-labelledby="atr-heading"
      className="border-t border-[color:hsl(var(--foreground))] pt-2"
    >
      <h2 id="atr-heading" className="text-[16px]">
        Action taken report
      </h2>

      <dl
        className={cn(
          "mt-2 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-3",
          muted,
        )}
      >
        {facts.preparedBy && (
          <div>
            <dt className="inline">Prepared by </dt>
            <dd className="inline text-[color:hsl(var(--foreground))]">
              {facts.preparedBy}
            </dd>
          </div>
        )}
        {facts.approvedBy && (
          <div>
            <dt className="inline">Approved by CAE </dt>
            <dd className="inline text-[color:hsl(var(--foreground))]">
              {facts.approvedBy}, {facts.approvedOn}
            </dd>
          </div>
        )}
        {facts.submittedOn && (
          <div>
            <dt className="inline">Submitted to {authority} </dt>
            <dd className="inline text-[color:hsl(var(--foreground))]">
              {facts.submittedOn}, ref {facts.submissionReference}
            </dd>
          </div>
        )}
        {facts.acceptedOn && (
          <div>
            <dt className="inline">Accepted </dt>
            <dd className="inline text-[color:hsl(var(--foreground))]">
              {facts.acceptedOn}
            </dd>
          </div>
        )}
        {facts.reopenCount > 0 && (
          <div>
            <dt className="inline">Reopened </dt>
            <dd className="inline text-[color:hsl(var(--foreground))]">
              {facts.reopenCount} time{facts.reopenCount === 1 ? "" : "s"}
            </dd>
          </div>
        )}
      </dl>

      {facts.comments && (
        <div className="mt-3 border-l-2 border-[color:hsl(var(--warning))] pl-3 text-[13px]">
          <p className={muted}>Latest comments from {authority}</p>
          <p className="whitespace-pre-wrap">{facts.comments}</p>
        </div>
      )}

      <label className={cn(fieldLabel, "mt-4")} htmlFor="atr-text">
        Action taken
      </label>
      {canEdit ? (
        <textarea
          id="atr-text"
          className={cn(fieldInput, "min-h-[180px] text-[16px]")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <p id="atr-text" className="mt-1 text-[16px] whitespace-pre-wrap">
          {atrText || <span className={muted}>Not yet drafted.</span>}
        </p>
      )}

      {error && (
        <p role="alert" className={cn("mt-2 text-[13px]", destructiveInk)}>
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-3">
        {canEdit && (
          <button
            type="button"
            className={buttonPlain}
            disabled={pending || !dirty}
            onClick={save}
          >
            Save draft
          </button>
        )}
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            className={
              action === "return_to_draft" || action === "reopen"
                ? buttonPlain
                : buttonPrimary
            }
            disabled={pending}
            onClick={() =>
              NEEDS_COMMENT.includes(action) || action === "submit_to_authority"
                ? setOpen(open === action ? null : action)
                : run(action)
            }
          >
            {label(action)}
          </button>
        ))}
        {actions.length === 0 && atrStatus !== "ACCEPTED" && (
          <p className={cn("text-[13px]", muted)}>
            {atrStatus === "UNDER_REVIEW"
              ? "Waiting for a CAE other than the preparer to review."
              : "No ATR step is open to you."}
          </p>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-l border-[color:hsl(var(--foreground))] pl-4">
          {NEEDS_COMMENT.includes(open) && (
            <label className={fieldLabel}>
              {open === "reopen"
                ? `Comments received from ${authority}`
                : "Why it goes back to draft"}
              <textarea
                className={cn(fieldInput, "min-h-[90px]")}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          )}
          {open === "submit_to_authority" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={fieldLabel}>
                Submission date
                <input
                  type="date"
                  className={fieldInput}
                  value={submissionDate}
                  onChange={(e) => setSubmissionDate(e.target.value)}
                />
              </label>
              <label className={fieldLabel}>
                Submission reference (forwarding letter no.)
                <input
                  className={fieldInput}
                  value={submissionReference}
                  maxLength={100}
                  onChange={(e) => setSubmissionReference(e.target.value)}
                />
              </label>
            </div>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              className={buttonPrimary}
              disabled={pending}
              onClick={() => run(open)}
            >
              {pending ? "Saving…" : "Confirm"}
            </button>
            <button
              type="button"
              className={buttonPlain}
              onClick={() => setOpen(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <StatusLine status={status} />
    </section>
  );
}
