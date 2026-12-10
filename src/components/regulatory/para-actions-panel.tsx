"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  addParaAction,
  updateParaActionStatus,
} from "@/actions/regulatory/para-actions";
import type { ParaActionOptions } from "@/data-access/regulatory";
import {
  departmentLabel,
  PARA_ACTION_STATUSES,
  paraActionStatusLabel,
  REGULATORY_DEPARTMENTS,
  type ParaActionStatus,
  type RegulatoryDepartment,
} from "@/lib/regulatory-hub";
import { cn } from "@/lib/utils";
import { StatusLine, useStatusLine } from "./status-line";
import {
  buttonPlain,
  buttonPrimary,
  destructiveInk,
  fieldInput,
  fieldLabel,
  linkClass,
  muted,
  stateWord,
  tableHead,
  tableRow,
} from "./ui";

export interface ParaActionView {
  id: string;
  description: string;
  ownerDepartment: string | null;
  ownerBranch: string | null;
  ownerUser: string | null;
  targetDate: string;
  status: string;
  linkedObservation: { id: string; title: string } | null;
  linkedComplianceItem: { id: string; title: string } | null;
}

const EMPTY = {
  description: "",
  ownerDepartment: "",
  ownerBranchId: "",
  ownerUserId: "",
  targetDate: "",
  link: "",
};

export function ParaActionsPanel({
  paraId,
  canManage,
  options,
  actions,
}: {
  paraId: string;
  canManage: boolean;
  options: ParaActionOptions | null;
  actions: ParaActionView[];
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const { status, show } = useStatusLine();
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState(EMPTY);
  const [error, setError] = React.useState<string | null>(null);

  function set<K extends keyof typeof EMPTY>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const [kind, linkId] = form.link.split(":");
    startTransition(async () => {
      const result = await addParaAction({
        regulatoryObservationId: paraId,
        description: form.description,
        ownerDepartment: form.ownerDepartment as "" | RegulatoryDepartment,
        ownerBranchId: form.ownerBranchId,
        ownerUserId: form.ownerUserId,
        targetDate: form.targetDate,
        linkedObservationId: kind === "obs" ? linkId : "",
        linkedComplianceItemId: kind === "ci" ? linkId : "",
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setForm(EMPTY);
      setAdding(false);
      show("Added action.");
      router.refresh();
    });
  }

  function changeStatus(id: string, next: ParaActionStatus) {
    startTransition(async () => {
      const result = await updateParaActionStatus({ id, status: next });
      if (!result.success) {
        show(result.error, "error");
        return;
      }
      show(`Marked ${paraActionStatusLabel(next).toLowerCase()}.`);
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="actions-heading"
      className="border-t border-[color:hsl(var(--foreground))] pt-2"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="actions-heading" className="text-[16px]">
          Actions and owners
        </h2>
        {canManage && options && !adding && (
          <button
            type="button"
            className={buttonPlain}
            onClick={() => setAdding(true)}
          >
            Map an action
          </button>
        )}
      </div>

      {actions.length === 0 ? (
        <p className={cn("mt-2 text-[13px]", muted)}>
          No action mapped to this para yet.
        </p>
      ) : (
        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={cn(tableHead, "py-2 pr-3")}>Action</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Owner</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Target</th>
              <th className={cn(tableHead, "py-2")}>Status</th>
            </tr>
          </thead>
          <tbody>
            {actions.map((a) => (
              <tr key={a.id} className={tableRow}>
                <td className="py-2 pr-3">
                  {a.description}
                  {a.linkedObservation && (
                    <div className="text-[12.5px]">
                      Rides on finding{" "}
                      <Link
                        className={linkClass}
                        href={`/findings/${a.linkedObservation.id}`}
                      >
                        {a.linkedObservation.title}
                      </Link>
                    </div>
                  )}
                  {a.linkedComplianceItem && (
                    <div className={cn("text-[12.5px]", muted)}>
                      Rides on compliance item: {a.linkedComplianceItem.title}
                    </div>
                  )}
                </td>
                <td className="py-2 pr-3">
                  {[
                    departmentLabel(a.ownerDepartment),
                    a.ownerBranch,
                    a.ownerUser,
                  ]
                    .filter(Boolean)
                    .join(" / ")}
                </td>
                <td className="py-2 pr-3 whitespace-nowrap">
                  {a.targetDate || <span className={muted}>—</span>}
                </td>
                <td className="py-2">
                  {canManage ? (
                    <select
                      aria-label={`Status of ${a.description}`}
                      className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-1 py-0.5"
                      value={a.status}
                      disabled={pending}
                      onChange={(e) =>
                        changeStatus(a.id, e.target.value as ParaActionStatus)
                      }
                    >
                      {PARA_ACTION_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {paraActionStatusLabel(s)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className={cn(
                        stateWord,
                        a.status === "DONE"
                          ? "text-[color:hsl(var(--success))]"
                          : muted,
                      )}
                    >
                      {paraActionStatusLabel(a.status)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {adding && options && (
        <form
          onSubmit={submit}
          className="mt-4 grid gap-3 border-l border-[color:hsl(var(--foreground))] pl-4 sm:grid-cols-2"
        >
          <label className={cn(fieldLabel, "sm:col-span-2")}>
            Action the bank will take
            <textarea
              className={cn(fieldInput, "min-h-[80px]")}
              value={form.description}
              required
              onChange={(e) => set("description", e.target.value)}
            />
          </label>
          <label className={fieldLabel}>
            Owner department
            <select
              className={fieldInput}
              value={form.ownerDepartment}
              onChange={(e) => set("ownerDepartment", e.target.value)}
            >
              <option value="">None</option>
              {REGULATORY_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {departmentLabel(d)}
                </option>
              ))}
            </select>
          </label>
          <label className={fieldLabel}>
            Owner branch
            <select
              className={fieldInput}
              value={form.ownerBranchId}
              onChange={(e) => set("ownerBranchId", e.target.value)}
            >
              <option value="">None</option>
              {options.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className={fieldLabel}>
            Responsible officer (notified)
            <select
              className={fieldInput}
              value={form.ownerUserId}
              onChange={(e) => set("ownerUserId", e.target.value)}
            >
              <option value="">None</option>
              {options.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label className={fieldLabel}>
            Target date
            <input
              type="date"
              className={fieldInput}
              value={form.targetDate}
              onChange={(e) => set("targetDate", e.target.value)}
            />
          </label>
          <label className={cn(fieldLabel, "sm:col-span-2")}>
            Rides on an existing record (optional)
            <select
              className={fieldInput}
              value={form.link}
              onChange={(e) => set("link", e.target.value)}
            >
              <option value="">None</option>
              {options.observations.length > 0 && (
                <optgroup label="Findings">
                  {options.observations.map((o) => (
                    <option key={o.id} value={`obs:${o.id}`}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {options.complianceItems.length > 0 && (
                <optgroup label="Compliance items">
                  {options.complianceItems.map((c) => (
                    <option key={c.id} value={`ci:${c.id}`}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {error && (
            <p
              role="alert"
              className={cn("text-[13px] sm:col-span-2", destructiveInk)}
            >
              {error}
            </p>
          )}
          <div className="flex gap-3 sm:col-span-2">
            <button type="submit" className={buttonPrimary} disabled={pending}>
              {pending ? "Saving…" : "Add action"}
            </button>
            <button
              type="button"
              className={buttonPlain}
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <StatusLine status={status} />
    </section>
  );
}
