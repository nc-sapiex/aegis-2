"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { scopeAreaLabel } from "@/lib/concurrent-audit-engine";
import {
  saveConcurrentAssignment,
  setConcurrentAssignmentActive,
} from "@/actions/concurrent-audit/assignments";

export interface AssignmentRow {
  id: string;
  auditorId: string;
  auditorName: string;
  firmName: string | null;
  firmRegistrationNo: string | null;
  branchId: string | null;
  hoFunction: string | null;
  entityLabel: string;
  periodicity: "WEEKLY" | "MONTHLY";
  templateIds: string[];
  startDate: string;
  endDate: string | null;
  isActive: boolean;
}

interface Option {
  id: string;
  label: string;
}

interface FormState {
  assignmentId?: string;
  auditorId: string;
  firmName: string;
  firmRegistrationNo: string;
  target: "BRANCH" | "HO";
  branchId: string;
  hoFunction: string;
  periodicity: "WEEKLY" | "MONTHLY";
  templateIds: string[];
  startDate: string;
  endDate: string;
}

const inputClass =
  "rounded-[2px] border border-[color:var(--border-strong)] px-2 py-1.5 text-[14px]";
const labelClass =
  "grid gap-1 text-[12.5px] text-[color:var(--muted-foreground)]";

export function AssignmentManager({
  assignments,
  auditors,
  branches,
  templates,
  today,
}: {
  assignments: AssignmentRow[];
  auditors: Option[];
  branches: Option[];
  templates: { id: string; scopeArea: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const blank = (): FormState => ({
    auditorId: auditors[0]?.id ?? "",
    firmName: "",
    firmRegistrationNo: "",
    target: "BRANCH",
    branchId: branches[0]?.id ?? "",
    hoFunction: "",
    periodicity: "MONTHLY",
    templateIds: templates.map((t) => t.id),
    startDate: today,
    endDate: "",
  });
  const [form, setForm] = useState<FormState | null>(null);
  const [message, setMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (a: AssignmentRow) =>
    setForm({
      assignmentId: a.id,
      auditorId: a.auditorId,
      firmName: a.firmName ?? "",
      firmRegistrationNo: a.firmRegistrationNo ?? "",
      target: a.branchId ? "BRANCH" : "HO",
      branchId: a.branchId ?? branches[0]?.id ?? "",
      hoFunction: a.hoFunction ?? "",
      periodicity: a.periodicity,
      templateIds: a.templateIds,
      startDate: a.startDate,
      endDate: a.endDate ?? "",
    });

  const save = async () => {
    if (!form) return;
    setBusy(true);
    const res = await saveConcurrentAssignment({
      assignmentId: form.assignmentId,
      auditorId: form.auditorId,
      firmName: form.firmName || null,
      firmRegistrationNo: form.firmRegistrationNo || null,
      branchId: form.target === "BRANCH" ? form.branchId || null : null,
      hoFunction: form.target === "HO" ? form.hoFunction || null : null,
      periodicity: form.periodicity,
      templateIds: form.templateIds,
      startDate: form.startDate,
      endDate: form.endDate || null,
    });
    setBusy(false);
    if (!res.success) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setForm(null);
    setMessage({ text: "Assignment saved", error: false });
    router.refresh();
  };

  const toggle = async (a: AssignmentRow) => {
    const res = await setConcurrentAssignmentActive(a.id, !a.isActive);
    setMessage(
      res.success
        ? {
            text: a.isActive ? "Assignment paused" : "Assignment resumed",
            error: false,
          }
        : { text: res.error, error: true },
    );
    if (res.success) router.refresh();
  };

  return (
    <div className="space-y-4">
      {auditors.length === 0 && (
        <p className="text-[13px] text-[color:var(--warning)]">
          No active user holds the Concurrent Auditor role. Give the role to the
          internal staff member or CA firm user in Admin → Users first.
        </p>
      )}

      {!form && (
        <button
          type="button"
          disabled={auditors.length === 0 || templates.length === 0}
          onClick={() => {
            setForm(blank());
            setMessage(null);
          }}
          className="rounded-[2px] border border-[color:var(--border-strong)] px-3 py-1.5 text-[13px] disabled:opacity-50"
        >
          New assignment
        </button>
      )}

      {message && (
        <p
          role="status"
          className={cn(
            "text-[13px]",
            message.error
              ? "text-[color:var(--destructive)]"
              : "text-[color:var(--muted-foreground)]",
          )}
        >
          {message.text}
        </p>
      )}

      {form && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="grid gap-3 border-t border-b border-[color:var(--foreground)] py-3"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <label className={labelClass}>
              Concurrent auditor
              <select
                value={form.auditorId}
                onChange={(e) =>
                  setForm({ ...form, auditorId: e.target.value })
                }
                className={inputClass}
              >
                {auditors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              CA firm · blank for internal staff
              <input
                value={form.firmName}
                onChange={(e) => setForm({ ...form, firmName: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Firm registration no. (FRN)
              <input
                value={form.firmRegistrationNo}
                onChange={(e) =>
                  setForm({ ...form, firmRegistrationNo: e.target.value })
                }
                className={inputClass}
              />
            </label>
          </div>

          <fieldset className="grid gap-2">
            <legend className="text-[12.5px] text-[color:var(--muted-foreground)]">
              Audits
            </legend>
            <div className="flex gap-4 text-[14px]">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="target"
                  checked={form.target === "BRANCH"}
                  onChange={() => setForm({ ...form, target: "BRANCH" })}
                />
                A branch
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="target"
                  checked={form.target === "HO"}
                  onChange={() => setForm({ ...form, target: "HO" })}
                />
                An HO function
              </label>
            </div>
            {form.target === "BRANCH" ? (
              <label className={labelClass}>
                Branch
                <select
                  data-testid="assignment-branch"
                  value={form.branchId}
                  onChange={(e) =>
                    setForm({ ...form, branchId: e.target.value })
                  }
                  className={inputClass}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className={labelClass}>
                HO function (for example Treasury, Investments, Clearing)
                <input
                  value={form.hoFunction}
                  onChange={(e) =>
                    setForm({ ...form, hoFunction: e.target.value })
                  }
                  className={inputClass}
                />
              </label>
            )}
          </fieldset>

          <div className="grid gap-3 md:grid-cols-3">
            <label className={labelClass}>
              Cadence
              <select
                value={form.periodicity}
                onChange={(e) =>
                  setForm({
                    ...form,
                    periodicity: e.target.value as "WEEKLY" | "MONTHLY",
                  })
                }
                className={inputClass}
              >
                <option value="MONTHLY">Monthly</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </label>
            <label className={labelClass}>
              From
              <input
                type="date"
                value={form.startDate}
                onChange={(e) =>
                  setForm({ ...form, startDate: e.target.value })
                }
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              To · optional
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className={inputClass}
              />
            </label>
          </div>

          <fieldset className="grid gap-1">
            <legend className="text-[12.5px] text-[color:var(--muted-foreground)]">
              Scope templates
            </legend>
            {templates.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-[14px]">
                <input
                  type="checkbox"
                  checked={form.templateIds.includes(t.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      templateIds: e.target.checked
                        ? [...form.templateIds, t.id]
                        : form.templateIds.filter((id) => id !== t.id),
                    })
                  }
                />
                {scopeAreaLabel(t.scopeArea)} · {t.name}
              </label>
            ))}
          </fieldset>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-[2px] border border-[color:var(--primary)] bg-[color:var(--primary)] px-3 py-1.5 text-[13px] text-[color:var(--primary-foreground)] disabled:opacity-50"
            >
              Save assignment
            </button>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="text-[13px] text-[color:var(--muted-foreground)] underline"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-b border-[color:var(--foreground)] text-left text-[12px] text-[color:var(--muted-foreground)]">
            <th className="py-2 pr-4 font-normal">Branch or function</th>
            <th className="py-2 pr-4 font-normal">Auditor</th>
            <th className="py-2 pr-4 font-normal">Cadence</th>
            <th className="py-2 pr-4 font-normal">Period</th>
            <th className="py-2 font-normal">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {assignments.length === 0 && (
            <tr>
              <td
                colSpan={5}
                className="py-3 text-[13px] text-[color:var(--muted-foreground)]"
              >
                No assignments yet.
              </td>
            </tr>
          )}
          {assignments.map((a) => (
            <tr key={a.id} className="border-b border-[color:var(--border)]">
              <td className="py-2.5 pr-4">
                {a.entityLabel}
                {!a.isActive && (
                  <span className="ml-2 text-[11px] tracking-wide text-[color:var(--muted-foreground)] uppercase">
                    Paused
                  </span>
                )}
              </td>
              <td className="py-2.5 pr-4">
                {a.auditorName}
                {a.firmName && (
                  <span className="block text-[12.5px] text-[color:var(--muted-foreground)]">
                    {a.firmName}
                    {a.firmRegistrationNo && ` · FRN ${a.firmRegistrationNo}`}
                  </span>
                )}
              </td>
              <td className="py-2.5 pr-4">
                {a.periodicity === "WEEKLY" ? "Weekly" : "Monthly"}
              </td>
              <td className="py-2.5 pr-4 tabular-nums">
                {a.startDate} to {a.endDate ?? "open"}
              </td>
              <td className="space-x-3 py-2.5 text-right text-[13px]">
                <button
                  type="button"
                  onClick={() => edit(a)}
                  className="text-[color:var(--primary)] underline"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void toggle(a)}
                  className="text-[color:var(--primary)] underline"
                >
                  {a.isActive ? "Pause" : "Resume"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
