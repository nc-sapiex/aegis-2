"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { saveRegulatoryMetrics } from "@/actions/risk-mis/regulatory-metrics";
import {
  RISK_DASHBOARDS,
  RISK_METRICS,
  type MetricUnit,
} from "@/lib/risk-mis-engine";
import {
  inputClass,
  mutedText,
  primaryButtonClass,
  thClass,
  trClass,
} from "./rag-word";

const UNIT_HINT: Record<MetricUnit, string> = {
  PERCENT: "%",
  AMOUNT: "₹",
  COUNT: "count",
  YEARS: "years",
};

/**
 * Quarterly RMC/Board inputs, one register per dashboard. Blank clears the
 * figure for the quarter. Outcome shows in the status line, not a toast.
 */
export function RegulatoryInputsForm({
  quarter,
  quarterText,
  values,
  remarks,
}: {
  quarter: string;
  quarterText: string;
  values: Record<string, number>;
  remarks: Record<string, string>;
}) {
  const router = useRouter();
  const initial = React.useMemo(
    () =>
      Object.fromEntries(
        RISK_METRICS.map((m) => [
          m.key,
          values[m.key] == null ? "" : String(values[m.key]),
        ]),
      ),
    [values],
  );
  const [draft, setDraft] = React.useState<Record<string, string>>(initial);
  const [notes, setNotes] = React.useState<Record<string, string>>(remarks);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<{
    text: string;
    error: boolean;
  } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const entries = [];
    for (const m of RISK_METRICS) {
      const raw = (draft[m.key] ?? "").replace(/[,₹\s%]/g, "");
      const changed =
        raw !== (initial[m.key] ?? "") ||
        (notes[m.key] ?? "") !== (remarks[m.key] ?? "");
      if (!changed) continue;
      const value = raw === "" ? null : Number(raw);
      if (value !== null && !Number.isFinite(value)) {
        setStatus({ text: `${m.label}: not a number.`, error: true });
        return;
      }
      entries.push({
        metricKey: m.key,
        value,
        remarks: notes[m.key]?.trim() || null,
      });
    }
    if (entries.length === 0) {
      setStatus({ text: "Nothing changed.", error: false });
      return;
    }
    setSaving(true);
    const res = await saveRegulatoryMetrics({ quarter, entries });
    setSaving(false);
    if (!res.success) {
      setStatus({ text: res.error, error: true });
      return;
    }
    setStatus({
      text: `Saved ${res.data.saved} figure${res.data.saved === 1 ? "" : "s"}${res.data.cleared ? `, cleared ${res.data.cleared}` : ""} for ${quarterText}.`,
      error: false,
    });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {RISK_DASHBOARDS.map((d) => (
        <fieldset key={d.id} className="space-y-1">
          <legend className="text-[16px] font-semibold">{d.title}</legend>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={thClass}>Metric</th>
                <th className={thClass}>Value</th>
                <th className={thClass}>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {RISK_METRICS.filter((m) => m.dashboard === d.id).map((m) => (
                <tr key={m.key} className={trClass}>
                  <td className="py-2 pr-3 align-top">
                    <label htmlFor={`m-${m.key}`}>{m.label}</label>
                    <div className={`text-[12.5px] ${mutedText}`}>{m.help}</div>
                  </td>
                  <td className="py-2 pr-3 align-top whitespace-nowrap">
                    <input
                      id={`m-${m.key}`}
                      name={m.key}
                      inputMode="decimal"
                      className={`${inputClass} w-36 text-right`}
                      value={draft[m.key] ?? ""}
                      onChange={(e) =>
                        setDraft((s) => ({ ...s, [m.key]: e.target.value }))
                      }
                    />{" "}
                    <span className={`text-[12.5px] ${mutedText}`}>
                      {UNIT_HINT[m.unit]}
                    </span>
                  </td>
                  <td className="py-2 align-top">
                    <input
                      aria-label={`${m.label} remarks`}
                      className={`${inputClass} w-full`}
                      value={notes[m.key] ?? ""}
                      maxLength={2000}
                      onChange={(e) =>
                        setNotes((s) => ({ ...s, [m.key]: e.target.value }))
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </fieldset>
      ))}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={saving} className={primaryButtonClass}>
          {saving ? "Saving…" : `Save figures for ${quarterText}`}
        </button>
        <p
          role="status"
          aria-live="polite"
          className={`text-[13px] ${status?.error ? "text-[color:hsl(var(--destructive))]" : mutedText}`}
        >
          {status?.text}
        </p>
      </div>
    </form>
  );
}
