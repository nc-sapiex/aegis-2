"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitAnnualPlan } from "@/actions/audit-plans/submit-annual-plan";
import { returnAnnualPlan } from "@/actions/audit-plans/return-annual-plan";
import { approveAnnualPlan } from "@/actions/audit-plans/approve-annual-plan";
import { recordBoardApproval } from "@/actions/audit-plans/record-board-approval";
import { reviseAnnualPlan } from "@/actions/audit-plans/revise-annual-plan";
import type { AnnualPlanAction } from "@/lib/annual-plan-state-machine";
import { cn } from "@/lib/utils";

export interface AnnualPlanActionsProps {
  annualPlanId: string;
  fiscalYearLabel: string;
  version: number;
  /** Actions the viewer may take, primary first. */
  actions: { action: AnnualPlanAction; label: string }[];
  /** Why an action the viewer holds a role for is not offered. */
  blockedReason: string | null;
}

const BUTTON =
  "rounded-[2px] border px-3 py-1.5 text-[13px] disabled:opacity-40";
const PRIMARY = `${BUTTON} border-[color:hsl(var(--primary))] text-[color:hsl(var(--primary))]`;
const SECONDARY = `${BUTTON} border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--foreground))]`;
const FIELD =
  "w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[14px]";
const LABEL = "block text-[12.5px] text-[color:hsl(var(--muted-foreground))]";

type Mode = null | "RETURN" | "RECORD_BOARD_APPROVAL" | "REVISE";

type Result = { success: true } | { success: false; error: string };

/**
 * The action a viewer may take on the current annual plan version.
 *
 * Submit and Approve run at once. Return, Record ACB approval and Revise open
 * an inline form under the strip first: a reason; a resolution reference and
 * date; a confirmation that names the new version. The outcome is shown in
 * place (no toast); success refreshes the server-rendered strip.
 */
export function AnnualPlanActions({
  annualPlanId,
  fiscalYearLabel,
  version,
  actions,
  blockedReason,
}: AnnualPlanActionsProps) {
  const router = useRouter();
  const formId = useId();
  const [mode, setMode] = useState<Mode>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [resolutionRef, setResolutionRef] = useState("");
  const [resolutionDate, setResolutionDate] = useState("");
  const [isPending, startTransition] = useTransition();

  function run(task: () => Promise<Result>, outcome: string) {
    setError(null);
    setDone(null);
    startTransition(async () => {
      const result = await task();
      if (result.success) {
        setMode(null);
        setReason("");
        setResolutionRef("");
        setResolutionDate("");
        setDone(outcome);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function start(action: AnnualPlanAction) {
    setError(null);
    setDone(null);
    if (action === "SUBMIT") {
      run(() => submitAnnualPlan({ annualPlanId }), "Submitted for approval.");
    } else if (action === "APPROVE") {
      run(() => approveAnnualPlan({ annualPlanId }), "Approved.");
    } else {
      setMode(action);
    }
  }

  // Keep the outcome line mounted after the refresh empties the actions
  // (a drafter has nothing left to do on a plan they just submitted).
  if (actions.length === 0 && !blockedReason && !done && !error) return null;

  return (
    <div className="flex max-w-md flex-col items-end gap-2 text-right">
      {actions.length > 0 && mode === null && (
        <div className="flex flex-wrap justify-end gap-2">
          {actions.map((a, i) => (
            <button
              key={a.action}
              type="button"
              className={i === 0 ? PRIMARY : SECONDARY}
              disabled={isPending}
              onClick={() => start(a.action)}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}

      {blockedReason && mode === null && (
        <p className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
          {blockedReason}
        </p>
      )}

      {mode === "RETURN" && (
        <form
          className="w-full space-y-2 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => returnAnnualPlan({ annualPlanId, reason }),
              "Returned to the drafter.",
            );
          }}
        >
          <label htmlFor={`${formId}-reason`} className={LABEL}>
            Reason for returning FY {fiscalYearLabel} v{version}
          </label>
          <textarea
            id={`${formId}-reason`}
            className={cn(FIELD, "min-h-20")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
          <FormButtons
            submitLabel="Return plan"
            pending={isPending}
            onCancel={() => setMode(null)}
          />
        </form>
      )}

      {mode === "RECORD_BOARD_APPROVAL" && (
        <form
          className="w-full space-y-2 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                recordBoardApproval({
                  annualPlanId,
                  resolutionRef,
                  resolutionDate,
                }),
              "ACB approval recorded.",
            );
          }}
        >
          <div>
            <label htmlFor={`${formId}-ref`} className={LABEL}>
              ACB resolution reference
            </label>
            <input
              id={`${formId}-ref`}
              className={FIELD}
              value={resolutionRef}
              onChange={(e) => setResolutionRef(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor={`${formId}-date`} className={LABEL}>
              Resolution date
            </label>
            <input
              id={`${formId}-date`}
              type="date"
              className={FIELD}
              value={resolutionDate}
              onChange={(e) => setResolutionDate(e.target.value)}
              required
            />
          </div>
          <FormButtons
            submitLabel="Record ACB approval"
            pending={isPending}
            onCancel={() => setMode(null)}
          />
        </form>
      )}

      {mode === "REVISE" && (
        <form
          className="w-full space-y-2 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => reviseAnnualPlan({ annualPlanId }),
              `v${version + 1} created as a draft.`,
            );
          }}
        >
          <p className="text-[13px]">
            Revising creates FY {fiscalYearLabel} v{version + 1} as a draft and
            marks v{version} superseded. Engagements still planned wait for v
            {version + 1} to be approved; engagements already under way are not
            affected.
          </p>
          <FormButtons
            submitLabel={`Create v${version + 1}`}
            pending={isPending}
            onCancel={() => setMode(null)}
          />
        </form>
      )}

      <p aria-live="polite" className="text-[12.5px]">
        {error && (
          <span role="alert" className="text-[color:hsl(var(--destructive))]">
            {error}
          </span>
        )}
        {done && !error && (
          <span className="text-[color:hsl(var(--muted-foreground))]">
            {done}
          </span>
        )}
      </p>
    </div>
  );
}

function FormButtons({
  submitLabel,
  pending,
  onCancel,
}: {
  submitLabel: string;
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button
        type="button"
        className={SECONDARY}
        onClick={onCancel}
        disabled={pending}
      >
        Cancel
      </button>
      <button type="submit" className={PRIMARY} disabled={pending}>
        {submitLabel}
      </button>
    </div>
  );
}
