"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  createCertification,
  saveCertificationChecklist,
  transitionCertification,
} from "@/actions/treasury/certification";
import {
  CERTIFICATION_CHECKLIST,
  checklistProblems,
  type CertificationStatus,
  type ChecklistAnswer,
  type ChecklistEntry,
} from "@/lib/treasury-certification";
import { BUTTON, INPUT, LABEL, MUTED, PRIMARY_BUTTON } from "./styles";
import { useStatusLine } from "./use-status-line";

export function OpenCertificationForm({
  defaultPeriod,
}: {
  defaultPeriod: string;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();
  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const period = String(
          new FormData(event.currentTarget).get("period") ?? "",
        );
        setPending(true);
        const result = await createCertification(period);
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        router.push(`/treasury/certifications/${result.data.id}`);
      }}
    >
      <div>
        <label htmlFor={`${id}-period`} className={LABEL}>
          Quarter (e.g. 2026-Q3)
        </label>
        <input
          id={`${id}-period`}
          name="period"
          defaultValue={defaultPeriod}
          pattern="\d{4}-Q[1-4]"
          className={INPUT}
          required
        />
      </div>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? "Opening…" : "Open certificate"}
      </button>
      {node}
    </form>
  );
}

const ANSWER_LABEL: Record<ChecklistAnswer, string> = {
  YES: "Yes",
  NO: "No",
  NA: "N/A",
};

/**
 * Checklist register: one row per item, Yes / No / N/A as a radiogroup, a
 * remark required on No. Editable only while the certificate is a draft.
 */
export function CertificationEditor({
  id,
  status,
  checklist: initial,
  auditorRemark: initialRemark,
  canEdit,
  canCertify,
  canReview,
}: {
  id: string;
  status: CertificationStatus;
  checklist: ChecklistEntry[];
  auditorRemark: string;
  canEdit: boolean;
  canCertify: boolean;
  canReview: boolean;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [checklist, setChecklist] = React.useState(initial);
  const [auditorRemark, setAuditorRemark] = React.useState(initialRemark);
  const [reviewRemark, setReviewRemark] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const editable = canEdit && status === "DRAFT";
  const problems = checklistProblems(checklist);

  function update(key: string, patch: Partial<ChecklistEntry>) {
    setDirty(true);
    setChecklist((list) =>
      list.map((e) => (e.key === key ? { ...e, ...patch } : e)),
    );
  }

  async function save(): Promise<boolean> {
    const result = await saveCertificationChecklist({
      id,
      checklist,
      auditorRemark,
    });
    if (!result.success) {
      show(result.error, "error");
      return false;
    }
    setDirty(false);
    return true;
  }

  async function step(transition: "certify" | "review" | "return") {
    setPending(true);
    if (transition === "certify" && dirty && !(await save())) {
      setPending(false);
      return;
    }
    const result = await transitionCertification({
      id,
      transition,
      remark: transition === "certify" ? undefined : reviewRemark,
    });
    setPending(false);
    if (!result.success) {
      show(result.error, "error");
      return;
    }
    show(
      transition === "certify"
        ? "Certified. The CAE has been notified."
        : transition === "review"
          ? "Reviewed."
          : "Returned to the auditor.",
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <ol className="border-t border-[color:hsl(var(--foreground))]">
        {CERTIFICATION_CHECKLIST.map((item, index) => {
          const entry = checklist.find((e) => e.key === item.key)!;
          const remarkDue = entry.answer === "NO" && !entry.remark.trim();
          return (
            <li
              key={item.key}
              className="grid gap-3 border-b border-[color:hsl(var(--border))] py-3 md:grid-cols-[2.5rem_1fr_auto]"
            >
              <span className={`text-[13px] ${MUTED}`}>{index + 1}</span>
              <div className="space-y-2">
                <p className="text-[16px] leading-snug">{item.text}</p>
                {(entry.answer === "NO" || entry.remark) && (
                  <div
                    className={
                      remarkDue
                        ? "border-l-2 border-[color:hsl(var(--warning))] pl-3"
                        : "pl-3"
                    }
                  >
                    <label htmlFor={`${item.key}-remark`} className={LABEL}>
                      Remark{" "}
                      {remarkDue && (
                        <span className="text-[11px] font-semibold tracking-[0.06em] text-[color:hsl(var(--warning))] uppercase">
                          Remarks due
                        </span>
                      )}
                    </label>
                    <textarea
                      id={`${item.key}-remark`}
                      rows={2}
                      value={entry.remark}
                      disabled={!editable}
                      onChange={(e) =>
                        update(item.key, { remark: e.target.value })
                      }
                      className={INPUT}
                    />
                  </div>
                )}
              </div>
              <div
                role="radiogroup"
                aria-label={`Item ${index + 1}`}
                className="flex gap-3 text-[13px]"
              >
                {(Object.keys(ANSWER_LABEL) as ChecklistAnswer[]).map((a) => (
                  <label key={a} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name={`${item.key}-answer`}
                      value={a}
                      checked={entry.answer === a}
                      disabled={!editable}
                      onChange={() => update(item.key, { answer: a })}
                      aria-label={`${ANSWER_LABEL[a]}, item ${index + 1}`}
                    />
                    {ANSWER_LABEL[a]}
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      <div>
        <label htmlFor="auditor-remark" className={LABEL}>
          Auditor&apos;s certificate remark
        </label>
        <textarea
          id="auditor-remark"
          rows={3}
          value={auditorRemark}
          disabled={!editable}
          onChange={(e) => {
            setDirty(true);
            setAuditorRemark(e.target.value);
          }}
          className={INPUT}
        />
      </div>

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={BUTTON}
            disabled={pending || !dirty}
            onClick={async () => {
              setPending(true);
              if (await save()) show("Saved.");
              setPending(false);
            }}
          >
            Save draft
          </button>
          {canCertify && (
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={pending || problems.length > 0}
              onClick={() => step("certify")}
            >
              Certify investments are held
            </button>
          )}
          {problems.length > 0 && (
            <span className={`text-[12.5px] ${MUTED}`}>
              {problems.length} item(s) still open.
            </span>
          )}
        </div>
      )}

      {status === "CERTIFIED" && canReview && (
        <div className="space-y-3 border-t border-[color:hsl(var(--foreground))] pt-3">
          <label htmlFor="review-remark" className={LABEL}>
            CAE review remark (required to return)
          </label>
          <textarea
            id="review-remark"
            rows={2}
            value={reviewRemark}
            onChange={(e) => setReviewRemark(e.target.value)}
            className={INPUT}
          />
          <div className="flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={pending}
              onClick={() => step("review")}
            >
              Mark reviewed
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={pending}
              onClick={() => step("return")}
            >
              Return to auditor
            </button>
          </div>
        </div>
      )}
      {node}
    </div>
  );
}
