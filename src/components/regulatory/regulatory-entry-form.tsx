"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  bulkCreateRegulatoryParas,
  createRegulatoryObservation,
} from "@/actions/regulatory/observations";
import { parseBulkParas } from "@/lib/regulatory-bulk-paras";
import {
  REGULATORY_RISK_CATEGORIES,
  REGULATORY_SEVERITIES,
  REGULATORY_SOURCES,
  riskCategoryLabel,
  sourceLabel,
} from "@/lib/regulatory-hub";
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

type Mode = "bulk" | "single";

export function RegulatoryEntryForm({ today }: { today: string }) {
  const router = useRouter();
  const [mode, setMode] = React.useState<Mode>("bulk");
  const [pending, startTransition] = React.useTransition();
  const { status, show } = useStatusLine();
  const [error, setError] = React.useState<string | null>(null);

  const [source, setSource] = React.useState<string>("RBI_INSPECTION");
  const [referenceNo, setReferenceNo] = React.useState("");
  const [dateReceived, setDateReceived] = React.useState(today);
  const [responseDueDate, setResponseDueDate] = React.useState("");

  const [bulkText, setBulkText] = React.useState("");
  const preview = React.useMemo(
    () => (bulkText.trim() ? parseBulkParas(bulkText) : null),
    [bulkText],
  );

  const [paraNo, setParaNo] = React.useState("");
  const [severity, setSeverity] = React.useState<string>("HIGH");
  const [riskCategory, setRiskCategory] = React.useState<string>("");
  const [description, setDescription] = React.useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const header = {
      source: source as (typeof REGULATORY_SOURCES)[number],
      referenceNo,
      dateReceived,
      responseDueDate,
    };
    startTransition(async () => {
      if (mode === "bulk") {
        const result = await bulkCreateRegulatoryParas({
          ...header,
          text: bulkText,
        });
        if (!result.success) {
          setError(result.error);
          return;
        }
        show(`Added ${result.data.created} paras.`);
        router.push(`/regulatory?reference=${encodeURIComponent(referenceNo)}`);
        return;
      }
      const result = await createRegulatoryObservation({
        ...header,
        paraNo,
        severity: severity as (typeof REGULATORY_SEVERITIES)[number],
        riskCategory: riskCategory as
          "" | (typeof REGULATORY_RISK_CATEGORIES)[number],
        description,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.push(`/regulatory/${result.data.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset className="grid gap-4 border-t border-[color:hsl(var(--foreground))] pt-3 sm:grid-cols-2">
        <legend className="sr-only">Source report</legend>
        <label className={fieldLabel}>
          Source
          <select
            className={fieldInput}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            {REGULATORY_SOURCES.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldLabel}>
          {source === "RBI_INSPECTION"
            ? "Inspection reference (RBI letter number)"
            : "Report reference"}
          <input
            className={fieldInput}
            value={referenceNo}
            maxLength={50}
            required
            onChange={(e) => setReferenceNo(e.target.value)}
          />
        </label>
        <label className={fieldLabel}>
          Date received
          <input
            type="date"
            className={fieldInput}
            value={dateReceived}
            required
            onChange={(e) => setDateReceived(e.target.value)}
          />
        </label>
        <label className={fieldLabel}>
          ATR due by
          <input
            type="date"
            className={fieldInput}
            value={responseDueDate}
            onChange={(e) => setResponseDueDate(e.target.value)}
          />
        </label>
      </fieldset>

      <div
        role="radiogroup"
        aria-label="Entry mode"
        className="flex gap-4 text-[13px]"
      >
        {(
          [
            ["bulk", "Paste all paras"],
            ["single", "One para"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="mode"
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            {label}
          </label>
        ))}
      </div>

      {mode === "bulk" ? (
        <div className="space-y-2">
          <label className={fieldLabel} htmlFor="bulk-paras">
            Paras: one per line, columns separated by a tab or “|”: para no |
            risk category | severity | observation. Paste straight from a
            spreadsheet; a header row is skipped.
          </label>
          <textarea
            id="bulk-paras"
            className={cn(
              fieldInput,
              "min-h-[220px] font-[inherit] text-[13px]",
            )}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={
              "2.1\tCredit\tMajor\tValuation reports not obtained before sanction in 14 housing loans.\n2.2\tKYC/AML\tMinor\tPeriodic KYC update pending for 312 accounts."
            }
          />
          {preview && (
            <div className="text-[13px]" aria-live="polite">
              <p className={muted}>
                {preview.rows.length} para{preview.rows.length === 1 ? "" : "s"}{" "}
                read
                {preview.errors.length > 0 &&
                  `, ${preview.errors.length} line${preview.errors.length === 1 ? "" : "s"} to fix`}
                .
              </p>
              {preview.errors.length > 0 && (
                <ul className={cn("mt-1 space-y-0.5", destructiveInk)}>
                  {preview.errors.slice(0, 8).map((e) => (
                    <li key={e.line}>
                      Line {e.line}: {e.message}
                    </li>
                  ))}
                </ul>
              )}
              {preview.rows.length > 0 && (
                <table className="mt-2 w-full tabular-nums">
                  <thead>
                    <tr className="border-b border-[color:hsl(var(--foreground))] text-left text-[12px] text-[color:hsl(var(--muted-foreground))]">
                      <th className="py-1 pr-2 font-normal">Para</th>
                      <th className="py-1 pr-2 font-normal">Category</th>
                      <th className="py-1 pr-2 font-normal">Severity</th>
                      <th className="py-1 font-normal">Observation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 50).map((r) => (
                      <tr
                        key={r.line}
                        className="border-b border-[color:hsl(var(--border))] align-top"
                      >
                        <td className="py-1 pr-2">{r.paraNo}</td>
                        <td className="py-1 pr-2">
                          {riskCategoryLabel(r.riskCategory)}
                        </td>
                        <td className="py-1 pr-2">{r.severity}</td>
                        <td className="py-1">{r.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={fieldLabel}>
            Para number
            <input
              className={fieldInput}
              value={paraNo}
              maxLength={20}
              onChange={(e) => setParaNo(e.target.value)}
            />
          </label>
          <label className={fieldLabel}>
            Severity
            <select
              className={fieldInput}
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {REGULATORY_SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className={fieldLabel}>
            Risk category
            <select
              className={fieldInput}
              value={riskCategory}
              onChange={(e) => setRiskCategory(e.target.value)}
            >
              <option value="">Not stated</option>
              {REGULATORY_RISK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {riskCategoryLabel(c)}
                </option>
              ))}
            </select>
          </label>
          <label className={cn(fieldLabel, "sm:col-span-3")}>
            Observation
            <textarea
              className={cn(fieldInput, "min-h-[140px] text-[16px]")}
              value={description}
              required
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
      )}

      {error && (
        <p role="alert" className={cn("text-[13px]", destructiveInk)}>
          {error}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          className={buttonPrimary}
          disabled={
            pending ||
            (mode === "bulk" &&
              (!preview || preview.errors.length > 0 || !preview.rows.length))
          }
        >
          {pending
            ? "Saving…"
            : mode === "bulk"
              ? `Add ${preview?.rows.length ?? 0} paras`
              : "Add para"}
        </button>
        <button
          type="button"
          className={buttonPlain}
          onClick={() => router.push("/regulatory")}
        >
          Cancel
        </button>
      </div>
      <StatusLine status={status} />
    </form>
  );
}
