"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createIssue } from "@/actions/issues/issues";
import {
  ISSUE_SEVERITIES,
  ISSUE_SOURCES,
  ISSUE_SOURCE_LABELS,
  ISSUE_TYPES,
  ISSUE_TYPE_LABELS,
} from "@/lib/issue-state-machine";
import * as s from "./styles";

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

export function IssueForm({
  owners,
}: {
  owners: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "");
    setError(null);
    startTransition(async () => {
      const result = await createIssue({
        title: get("title"),
        description: get("description"),
        source: get("source") as (typeof ISSUE_SOURCES)[number],
        sourceReference: get("sourceReference") || null,
        issueType: get("issueType") as (typeof ISSUE_TYPES)[number],
        severity: get("severity") as (typeof ISSUE_SEVERITIES)[number],
        rootCause: get("rootCause") || null,
        riskTheme: get("riskTheme") || null,
        ownerId: get("ownerId") || null,
        dueDate: get("dueDate") || null,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.push(`/issues/${result.data.id}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="max-w-2xl space-y-4">
      <div className="space-y-1">
        <label htmlFor="title" className={s.label}>
          Title
        </label>
        <input
          id="title"
          name="title"
          required
          maxLength={200}
          className={s.input}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="description" className={s.label}>
          Description
        </label>
        <textarea
          id="description"
          name="description"
          required
          rows={4}
          className={s.input}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="source" className={s.label}>
            Source
          </label>
          <select
            id="source"
            name="source"
            className={s.input}
            defaultValue="INTERNAL_AUDIT"
          >
            {ISSUE_SOURCES.map((src) => (
              <option key={src} value={src}>
                {ISSUE_SOURCE_LABELS[src]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="sourceReference" className={s.label}>
            Source reference (inspection para, report number)
          </label>
          <input
            id="sourceReference"
            name="sourceReference"
            maxLength={200}
            className={s.input}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="issueType" className={s.label}>
            Type
          </label>
          <select id="issueType" name="issueType" className={s.input}>
            {ISSUE_TYPES.map((t) => (
              <option key={t} value={t}>
                {ISSUE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="severity" className={s.label}>
            Severity
          </label>
          <select
            id="severity"
            name="severity"
            className={s.input}
            defaultValue="MEDIUM"
          >
            {ISSUE_SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {SEVERITY_LABEL[sev]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="ownerId" className={s.label}>
            Owner
          </label>
          <select
            id="ownerId"
            name="ownerId"
            className={s.input}
            defaultValue=""
          >
            <option value="">Assign later</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="dueDate" className={s.label}>
            Target remediation date
          </label>
          <input id="dueDate" name="dueDate" type="date" className={s.input} />
        </div>
        <div className="space-y-1">
          <label htmlFor="riskTheme" className={s.label}>
            Risk theme
          </label>
          <input
            id="riskTheme"
            name="riskTheme"
            maxLength={50}
            className={s.input}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="rootCause" className={s.label}>
          Root cause
        </label>
        <textarea
          id="rootCause"
          name="rootCause"
          rows={3}
          className={s.input}
        />
      </div>
      {error && (
        <p
          role="alert"
          className="text-[13px] text-[color:hsl(var(--destructive))]"
        >
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={s.primaryButton}>
          {pending ? "Raising…" : "Raise issue"}
        </button>
        <button
          type="button"
          className={s.button}
          onClick={() => router.push("/issues")}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
