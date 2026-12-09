"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn, formatDate } from "@/lib/utils";
import type { IssueDetail, IssueDetailPlan } from "@/data-access/issues";
import {
  ISSUE_SOURCE_LABELS,
  ISSUE_STATUS_LABELS,
  ISSUE_TYPE_LABELS,
  MIN_RISK_JUSTIFICATION,
  isTerminalIssueStatus,
  type IssueSource,
  type IssueType,
} from "@/lib/issue-state-machine";
import {
  ACTION_PLAN_PRIORITIES,
  ACTION_PLAN_STATUS_LABELS,
  MILESTONE_STATUSES,
  MILESTONE_STATUS_LABELS,
  PRIORITY_LABELS,
  remainingWeight,
  validateMilestoneWeights,
  type ActionPlanPriority,
  type MilestoneStatus,
} from "@/lib/action-plan-engine";
import {
  acceptIssueRisk,
  approveIssueClosure,
  assignIssueOwner,
  rejectIssueClosure,
  requestIssueClosure,
} from "@/actions/issues/issues";
import {
  addMilestone,
  cancelActionPlan,
  completeActionPlan,
  createActionPlan,
  reviseActionPlanDueDate,
  setMilestoneStatus,
} from "@/actions/issues/action-plans";
import * as s from "./styles";

type Result = { success: true } | { success: false; error: string };
type Run = (fn: () => Promise<Result>, done: string) => void;

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

function useRunner() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [status, setStatus] = React.useState<{
    text: string;
    tone: "ok" | "error";
  } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const run: Run = (fn, done) => {
    startTransition(async () => {
      const result = await fn();
      const next = result.success
        ? { text: done, tone: "ok" as const }
        : { text: result.error, tone: "error" as const };
      setStatus(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus(null), 2400);
      if (result.success) router.refresh();
    });
  };
  return { run, pending, status };
}

function formValue(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? "");
}

export function IssueDetailView({
  issue,
  owners,
  currentUserId,
  canManage,
  canAcceptRisk,
}: {
  issue: IssueDetail;
  owners: { id: string; name: string }[];
  currentUserId: string;
  canManage: boolean;
  canAcceptRisk: boolean;
}) {
  const { run, pending, status } = useRunner();
  const terminal = isTerminalIssueStatus(issue.status);
  const closurePending = issue.closureRequestedById !== null;
  const canDecideClosure =
    canManage &&
    closurePending &&
    issue.closureRequestedById !== currentUserId &&
    issue.owner?.id !== currentUserId;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link href="/issues" className={cn(s.link, "text-[13px]")}>
          Issues
        </Link>
        <p className="text-[13px] tabular-nums">
          {issue.issueCode ?? "Uncoded issue"}{" "}
          <span className={s.statusWord(issue.status)}>
            {ISSUE_STATUS_LABELS[issue.status]}
            {closurePending ? " · closure pending" : ""}
          </span>
          {issue.overdueDays > 0 && (
            <span className={cn(s.overdueWord, "ml-2")}>
              Overdue {issue.overdueDays} d
            </span>
          )}
        </p>
        <h1 className={s.pageTitle}>{issue.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className={s.severityTag(issue.severity)}>
            {SEVERITY_LABEL[issue.severity] ?? issue.severity}
          </span>
          <span
            className={cn(
              s.tag,
              "border-[color:hsl(var(--border-strong))]",
              s.muted,
            )}
          >
            {ISSUE_SOURCE_LABELS[issue.source as IssueSource] ?? issue.source}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-4">
          <div>
            <dt className={s.muted}>Type</dt>
            <dd>
              {ISSUE_TYPE_LABELS[issue.issueType as IssueType] ??
                issue.issueType}
            </dd>
          </div>
          <div>
            <dt className={s.muted}>Owner</dt>
            <dd>{issue.owner?.name ?? "Unowned"}</dd>
          </div>
          <div>
            <dt className={s.muted}>Raised by</dt>
            <dd>
              {issue.raisedBy?.name ?? "—"} · {formatDate(issue.createdAt)}
            </dd>
          </div>
          <div>
            <dt className={s.muted}>Target date</dt>
            <dd>{issue.dueDate ? formatDate(issue.dueDate) : "—"}</dd>
          </div>
          {issue.sourceReference && (
            <div>
              <dt className={s.muted}>Source reference</dt>
              <dd>{issue.sourceReference}</dd>
            </div>
          )}
          {issue.observation && (
            <div>
              <dt className={s.muted}>Observation</dt>
              <dd>
                <Link
                  href={`/findings/${issue.observation.id}`}
                  className={s.link}
                >
                  {issue.observation.title}
                </Link>
              </dd>
            </div>
          )}
          {issue.riskTheme && (
            <div>
              <dt className={s.muted}>Risk theme</dt>
              <dd>{issue.riskTheme}</dd>
            </div>
          )}
        </dl>
      </header>

      <section className="space-y-2">
        <h2 className={s.sectionTitle}>Issue</h2>
        <p className="text-[16px] whitespace-pre-line">{issue.description}</p>
        {issue.rootCause && (
          <p className="text-[13px]">
            <span className={s.muted}>Root cause. </span>
            {issue.rootCause}
          </p>
        )}
      </section>

      <section className="space-y-3" aria-label="Closure">
        <h2 className={s.sectionTitle}>Closure</h2>
        <p className="text-[13px] tabular-nums">
          {issue.closure.completedPlans} of {issue.closure.activePlans} active
          action plans complete · {issue.closure.completionPct}% done
        </p>

        {issue.status === "CLOSED" && (
          <p className="text-[13px]">
            Closed {issue.closedAt ? formatDate(issue.closedAt) : ""}.
            {issue.closureRemarks ? ` ${issue.closureRemarks}` : ""}
          </p>
        )}
        {issue.status === "ACCEPTED_RISK" && (
          <p className="text-[13px]">
            Residual risk accepted{" "}
            {issue.acceptedAt ? formatDate(issue.acceptedAt) : ""}:{" "}
            {issue.acceptanceReason}
          </p>
        )}

        {!terminal && closurePending && (
          <div className="space-y-2 border-l border-[color:hsl(var(--foreground))] pl-3">
            <p className="text-[13px]">
              Closure requested{" "}
              {issue.closureRequestedAt
                ? formatDate(issue.closureRequestedAt)
                : ""}
              : {issue.closureRemarks}
            </p>
            {canDecideClosure ? (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => e.preventDefault()}
              >
                <label className="min-w-64 flex-1 space-y-1">
                  <span className={s.label}>Checker remarks</span>
                  <input name="remarks" className={s.input} />
                </label>
                <button
                  type="button"
                  disabled={pending}
                  className={s.primaryButton}
                  onClick={(e) => {
                    const remarks = formValue(e.currentTarget.form!, "remarks");
                    run(
                      () => approveIssueClosure({ issueId: issue.id, remarks }),
                      "Issue closed.",
                    );
                  }}
                >
                  Approve closure
                </button>
                <button
                  type="button"
                  disabled={pending}
                  className={s.button}
                  onClick={(e) => {
                    const remarks = formValue(e.currentTarget.form!, "remarks");
                    run(
                      () => rejectIssueClosure({ issueId: issue.id, remarks }),
                      "Closure request sent back.",
                    );
                  }}
                >
                  Send back
                </button>
              </form>
            ) : (
              <p className={s.meta}>
                A different user — not the requester or the issue owner —
                approves closure.
              </p>
            )}
          </div>
        )}

        {!terminal &&
          !closurePending &&
          canManage &&
          issue.closure.readyForClosure && (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const remarks = formValue(e.currentTarget, "remarks");
                run(
                  () => requestIssueClosure({ issueId: issue.id, remarks }),
                  "Closure requested.",
                );
              }}
            >
              <label className="min-w-64 flex-1 space-y-1">
                <span className={s.label}>What was verified</span>
                <input name="remarks" required className={s.input} />
              </label>
              <button
                type="submit"
                disabled={pending}
                className={s.primaryButton}
              >
                Request closure
              </button>
            </form>
          )}

        {!terminal && canManage && (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const ownerId = formValue(e.currentTarget, "ownerId");
              run(
                () => assignIssueOwner({ issueId: issue.id, ownerId }),
                "Owner assigned.",
              );
            }}
          >
            <label className="space-y-1">
              <span className={s.label}>Issue owner</span>
              <select
                name="ownerId"
                defaultValue={issue.owner?.id ?? ""}
                className={s.input}
                required
              >
                <option value="" disabled>
                  Choose an owner
                </option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={pending} className={s.button}>
              Assign
            </button>
          </form>
        )}

        {!terminal && canAcceptRisk && (
          <details className="text-[13px]">
            <summary className={cn(s.link, "cursor-pointer")}>
              Accept the residual risk
            </summary>
            <form
              className="mt-2 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const justification = formValue(
                  e.currentTarget,
                  "justification",
                );
                run(
                  () => acceptIssueRisk({ issueId: issue.id, justification }),
                  "Risk accepted.",
                );
              }}
            >
              <label className="block space-y-1">
                <span className={s.label}>
                  Justification (at least {MIN_RISK_JUSTIFICATION} characters)
                </span>
                <textarea
                  name="justification"
                  required
                  minLength={MIN_RISK_JUSTIFICATION}
                  rows={3}
                  className={cn(
                    s.input,
                    "border-l-2 border-l-[color:hsl(var(--warning))]",
                  )}
                />
              </label>
              <button type="submit" disabled={pending} className={s.button}>
                Accept risk
              </button>
            </form>
          </details>
        )}
      </section>

      <section className="space-y-4" aria-label="Action plans">
        <h2 className={s.sectionTitle}>Action plans</h2>
        {issue.plans.length === 0 && (
          <p className={s.meta}>No action plan yet.</p>
        )}
        {issue.plans.map((plan) => (
          <PlanBlock
            key={plan.id}
            plan={plan}
            terminal={terminal}
            canManage={canManage}
            isOwner={plan.owner?.id === currentUserId}
            run={run}
            pending={pending}
          />
        ))}
        {!terminal && canManage && (
          <NewPlanForm
            issueId={issue.id}
            owners={owners}
            run={run}
            pending={pending}
          />
        )}
      </section>

      {status && (
        <div
          role="status"
          className={cn(
            "fixed bottom-4 left-4 z-50 rounded-[2px] border bg-[color:hsl(var(--background))] px-3 py-1.5 text-[13px]",
            status.tone === "error"
              ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
              : "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--foreground))]",
          )}
        >
          {status.text}
        </div>
      )}
    </div>
  );
}

function PlanBlock({
  plan,
  terminal,
  canManage,
  isOwner,
  run,
  pending,
}: {
  plan: IssueDetailPlan;
  terminal: boolean;
  canManage: boolean;
  isOwner: boolean;
  run: Run;
  pending: boolean;
}) {
  const finished = plan.status === "COMPLETED" || plan.status === "CANCELLED";
  const editable = !terminal && plan.status !== "CANCELLED";
  const canMove = editable && (canManage || isOwner);
  const weights = validateMilestoneWeights(plan.milestones);
  const left = remainingWeight(plan.milestones);
  const activeMilestones = plan.milestones.filter(
    (m) => m.status !== "CANCELLED",
  ).length;

  return (
    <article className="space-y-2 border-t border-[color:hsl(var(--border-strong))] pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-semibold">{plan.title}</h3>
          <p className="text-[11px] tracking-[0.06em] uppercase">
            <span
              className={
                plan.status === "COMPLETED"
                  ? "text-[color:hsl(var(--success))]"
                  : s.muted
              }
            >
              {ACTION_PLAN_STATUS_LABELS[plan.status]}
            </span>
            {plan.overdue && (
              <span className="ml-2 text-[color:hsl(var(--destructive))]">
                Overdue
              </span>
            )}
          </p>
        </div>
        <p className="text-[13px] tabular-nums">{plan.completionPct}% done</p>
      </div>
      <p className="text-[13px] whitespace-pre-line">{plan.description}</p>
      <p className={s.meta}>
        Owner {plan.owner?.name ?? "—"} ·{" "}
        {PRIORITY_LABELS[plan.priority as ActionPlanPriority] ?? plan.priority}{" "}
        · due {formatDate(plan.effectiveDueDate)}
        {plan.revisedDueDate && ` (originally ${formatDate(plan.dueDate)})`}
      </p>

      {plan.milestones.length > 0 && (
        <table className={s.register}>
          <thead>
            <tr className={s.registerHead}>
              <th className={s.cell} scope="col">
                Milestone
              </th>
              <th className={s.cell} scope="col">
                Target
              </th>
              <th className={cn(s.cell, "text-right")} scope="col">
                Weight
              </th>
              <th className={s.cell} scope="col">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {plan.milestones.map((m) => (
              <tr key={m.id} className={s.registerRow}>
                <td className={s.cell}>
                  {m.title}
                  {m.overdue && <div className={s.overdueWord}>Overdue</div>}
                </td>
                <td className={cn(s.cell, "whitespace-nowrap")}>
                  {formatDate(m.targetDate)}
                </td>
                <td className={cn(s.cell, "text-right")}>{m.weightPct}%</td>
                <td className={s.cell}>
                  {canMove ? (
                    <select
                      aria-label={`Status of ${m.title}`}
                      value={m.status}
                      disabled={pending}
                      className={s.input}
                      onChange={(e) => {
                        const next = e.target.value as MilestoneStatus;
                        run(
                          () =>
                            setMilestoneStatus({
                              milestoneId: m.id,
                              status: next,
                            }),
                          "Milestone updated.",
                        );
                      }}
                    >
                      {MILESTONE_STATUSES.filter(
                        (st) =>
                          canManage || st !== "CANCELLED" || m.status === st,
                      ).map((st) => (
                        <option key={st} value={st}>
                          {MILESTONE_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    MILESTONE_STATUS_LABELS[m.status]
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!weights.valid && (
        <p className="text-[12.5px] text-[color:hsl(var(--warning))]">
          {weights.reason} Completion is measured over the weight allocated.
        </p>
      )}

      {editable && (
        <div className="flex flex-wrap gap-3 text-[13px]">
          {canManage && left > 0 && (
            <details>
              <summary className={cn(s.link, "cursor-pointer")}>
                Add milestone
              </summary>
              <form
                className="mt-2 flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  run(
                    () =>
                      addMilestone({
                        actionPlanId: plan.id,
                        title: formValue(f, "title"),
                        targetDate: formValue(f, "targetDate"),
                        weightPct: Number(formValue(f, "weightPct")),
                      }),
                    "Milestone added.",
                  );
                }}
              >
                <label className="space-y-1">
                  <span className={s.label}>Milestone</span>
                  <input name="title" required className={s.input} />
                </label>
                <label className="space-y-1">
                  <span className={s.label}>Target date</span>
                  <input
                    name="targetDate"
                    type="date"
                    required
                    className={s.input}
                  />
                </label>
                <label className="w-24 space-y-1">
                  <span className={s.label}>Weight %</span>
                  <input
                    name="weightPct"
                    type="number"
                    min={1}
                    max={left}
                    defaultValue={left}
                    required
                    className={s.input}
                  />
                </label>
                <button type="submit" disabled={pending} className={s.button}>
                  Add
                </button>
              </form>
            </details>
          )}
          {canManage && !finished && (
            <details>
              <summary className={cn(s.link, "cursor-pointer")}>
                Revise due date
              </summary>
              <form
                className="mt-2 flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  run(
                    () =>
                      reviseActionPlanDueDate({
                        actionPlanId: plan.id,
                        revisedDueDate: formValue(f, "revisedDueDate"),
                        reason: formValue(f, "reason"),
                      }),
                    "Due date revised.",
                  );
                }}
              >
                <label className="space-y-1">
                  <span className={s.label}>New due date</span>
                  <input
                    name="revisedDueDate"
                    type="date"
                    required
                    className={s.input}
                  />
                </label>
                <label className="min-w-64 flex-1 space-y-1">
                  <span className={s.label}>Reason</span>
                  <input name="reason" required className={s.input} />
                </label>
                <button type="submit" disabled={pending} className={s.button}>
                  Revise
                </button>
              </form>
            </details>
          )}
          {(canManage || isOwner) && !finished && activeMilestones === 0 && (
            <button
              type="button"
              disabled={pending}
              className={s.button}
              onClick={() =>
                run(
                  () => completeActionPlan({ actionPlanId: plan.id }),
                  "Plan completed.",
                )
              }
            >
              Mark complete
            </button>
          )}
          {canManage && (
            <button
              type="button"
              disabled={pending}
              className={s.button}
              onClick={() => {
                if (!window.confirm(`Cancel the plan "${plan.title}"?`)) return;
                run(
                  () => cancelActionPlan({ actionPlanId: plan.id }),
                  "Plan cancelled.",
                );
              }}
            >
              Cancel plan
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function NewPlanForm({
  issueId,
  owners,
  run,
  pending,
}: {
  issueId: string;
  owners: { id: string; name: string }[];
  run: Run;
  pending: boolean;
}) {
  return (
    <details className="border-t border-[color:hsl(var(--border-strong))] pt-3 text-[13px]">
      <summary className={cn(s.link, "cursor-pointer")}>
        Add action plan
      </summary>
      <form
        className="mt-3 max-w-2xl space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          run(
            () =>
              createActionPlan({
                issueId,
                title: formValue(f, "title"),
                description: formValue(f, "description"),
                priority: formValue(f, "priority") as ActionPlanPriority,
                ownerId: formValue(f, "ownerId"),
                dueDate: formValue(f, "dueDate"),
              }),
            "Action plan added.",
          );
        }}
      >
        <label className="block space-y-1">
          <span className={s.label}>Corrective action</span>
          <input name="title" required className={s.input} />
        </label>
        <label className="block space-y-1">
          <span className={s.label}>Description</span>
          <textarea name="description" required rows={3} className={s.input} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className={s.label}>Owner</span>
            <select name="ownerId" required defaultValue="" className={s.input}>
              <option value="" disabled>
                Choose an owner
              </option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={s.label}>Priority</span>
            <select
              name="priority"
              defaultValue="SHORT_TERM"
              className={s.input}
            >
              {ACTION_PLAN_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={s.label}>Due date</span>
            <input name="dueDate" type="date" required className={s.input} />
          </label>
        </div>
        <button type="submit" disabled={pending} className={s.primaryButton}>
          Add plan
        </button>
      </form>
    </details>
  );
}
