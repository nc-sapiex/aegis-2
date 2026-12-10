"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  importHousekeepingCsv,
  resetHousekeepingThreshold,
  saveHousekeepingReadings,
  saveHousekeepingThreshold,
} from "@/actions/risk-mis/housekeeping";
import {
  HOUSEKEEPING_CSV_HEADER,
  HOUSEKEEPING_METRICS,
  defaultThresholds,
  monthPeriodLabel,
  type BranchRef,
  type HousekeepingMeasure,
  type HousekeepingMetricType,
  type ThresholdTable,
} from "@/lib/housekeeping-engine";
import {
  buttonClass,
  inputClass,
  mutedText,
  primaryButtonClass,
  thClass,
  trClass,
} from "./rag-word";

export interface ReadingSnapshot {
  branchId: string;
  metricType: HousekeepingMetricType;
  count: number | null;
  amount: number | null;
  ageDays: number | null;
  remarks: string | null;
}

type Status = { text: string; error: boolean } | null;

function useStatus() {
  const [status, setStatus] = React.useState<Status>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = React.useCallback((text: string, error = false) => {
    setStatus({ text, error });
    if (timer.current) clearTimeout(timer.current);
    if (!error) timer.current = setTimeout(() => setStatus(null), 2400);
  }, []);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return [status, show] as const;
}

function StatusLine({ status }: { status: Status }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={`text-[13px] ${status?.error ? "text-[color:hsl(var(--destructive))]" : mutedText}`}
    >
      {status?.text}
    </p>
  );
}

const MEASURE_FIELDS: {
  measure: HousekeepingMeasure;
  field: "count" | "amount" | "ageDays";
}[] = [
  { measure: "COUNT", field: "count" },
  { measure: "AMOUNT", field: "amount" },
  { measure: "AGE_DAYS", field: "ageDays" },
];

function toNumber(raw: string): number | null | "invalid" {
  const cleaned = raw.replace(/[,₹\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : "invalid";
}

// ─── Manual entry ──────────────────────────────────────────────────────────

function EntryForm({
  period,
  branches,
  readings,
}: {
  period: string;
  branches: BranchRef[];
  readings: ReadingSnapshot[];
}) {
  const [branchId, setBranchId] = React.useState(branches[0]?.id ?? "");

  if (branches.length === 0) {
    return <p className={`text-[13px] ${mutedText}`}>No branches recorded.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-[13px]">
        <label htmlFor="hk-branch">Branch</label>
        <select
          id="hk-branch"
          className={inputClass}
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} {b.name}
            </option>
          ))}
        </select>
        <span className={mutedText}>{monthPeriodLabel(period)}</span>
      </div>
      {/* Keyed by branch so the draft starts from that branch's readings. */}
      <BranchEntryForm
        key={branchId}
        period={period}
        branchId={branchId}
        readings={readings.filter((r) => r.branchId === branchId)}
      />
    </div>
  );
}

function initialDraft(readings: ReadingSnapshot[]): Record<string, string> {
  const byType = new Map(readings.map((r) => [r.metricType, r]));
  const out: Record<string, string> = {};
  for (const def of HOUSEKEEPING_METRICS) {
    const r = byType.get(def.type);
    for (const { field } of MEASURE_FIELDS) {
      const v = r?.[field];
      out[`${def.type}.${field}`] = v == null ? "" : String(v);
    }
    out[`${def.type}.remarks`] = r?.remarks ?? "";
  }
  return out;
}

function BranchEntryForm({
  period,
  branchId,
  readings,
}: {
  period: string;
  branchId: string;
  readings: ReadingSnapshot[];
}) {
  const router = useRouter();
  const [status, show] = useStatus();
  const [saving, setSaving] = React.useState(false);
  const [draft, setDraft] = React.useState<Record<string, string>>(() =>
    initialDraft(readings),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const out = [];
    for (const def of HOUSEKEEPING_METRICS) {
      const reading: Record<string, unknown> = { metricType: def.type };
      for (const { measure, field } of MEASURE_FIELDS) {
        if (!def.measures.some((m) => m.measure === measure)) continue;
        const n = toNumber(draft[`${def.type}.${field}`] ?? "");
        if (n === "invalid") {
          show(`${def.label}: not a number.`, true);
          return;
        }
        reading[field] = n;
      }
      reading.remarks = draft[`${def.type}.remarks`]?.trim() || null;
      out.push(reading);
    }
    setSaving(true);
    const res = await saveHousekeepingReadings({
      branchId,
      period,
      readings: out,
    });
    setSaving(false);
    if (!res.success) {
      show(res.error, true);
      return;
    }
    show(
      `Saved ${res.data.saved} reading${res.data.saved === 1 ? "" : "s"} for ${monthPeriodLabel(period)}${res.data.escalated ? `; ${res.data.escalated} escalated to the HIA` : ""}.`,
    );
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={thClass}>Metric</th>
            <th className={thClass}>Count</th>
            <th className={thClass}>Amount (₹)</th>
            <th className={thClass}>Age (days)</th>
            <th className={thClass}>Remarks</th>
          </tr>
        </thead>
        <tbody>
          {HOUSEKEEPING_METRICS.map((def) => (
            <tr key={def.type} className={trClass}>
              <td className="py-2 pr-3 align-top">
                {def.label}
                <div className={`text-[12.5px] ${mutedText}`}>
                  {def.measures.map((m) => m.label).join(" · ")}
                </div>
              </td>
              {MEASURE_FIELDS.map(({ measure, field }) => {
                const m = def.measures.find((x) => x.measure === measure);
                return (
                  <td key={field} className="py-2 pr-3 align-top">
                    {m ? (
                      <input
                        aria-label={`${def.label}, ${m.label}`}
                        inputMode="decimal"
                        className={`${inputClass} w-28 text-right`}
                        value={draft[`${def.type}.${field}`] ?? ""}
                        onChange={(e) =>
                          setDraft((s) => ({
                            ...s,
                            [`${def.type}.${field}`]: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      <span className={mutedText}>—</span>
                    )}
                  </td>
                );
              })}
              <td className="py-2 align-top">
                <input
                  aria-label={`${def.label}, remarks`}
                  className={`${inputClass} w-full`}
                  maxLength={2000}
                  value={draft[`${def.type}.remarks`] ?? ""}
                  onChange={(e) =>
                    setDraft((s) => ({
                      ...s,
                      [`${def.type}.remarks`]: e.target.value,
                    }))
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-4">
        <button type="submit" disabled={saving} className={primaryButtonClass}>
          {saving ? "Saving…" : "Save readings"}
        </button>
        <StatusLine status={status} />
      </div>
    </form>
  );
}

// ─── CSV import ────────────────────────────────────────────────────────────

function CsvImport() {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [status, show] = useStatus();
  const [busy, setBusy] = React.useState(false);
  const [lineErrors, setLineErrors] = React.useState<
    { line: number; message: string }[]
  >([]);

  async function onFile(file: File) {
    setBusy(true);
    setLineErrors([]);
    const csv = await file.text();
    const res = await importHousekeepingCsv({ csv });
    setBusy(false);
    if (input.current) input.current.value = "";
    if (!res.success) {
      show(res.error, true);
      setLineErrors(res.lineErrors ?? []);
      return;
    }
    show(
      `Imported ${res.data.imported} reading${res.data.imported === 1 ? "" : "s"}${res.data.escalated ? `; ${res.data.escalated} escalated to the HIA` : ""}.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-2 text-[13px]">
      <p className={mutedText}>
        Columns:{" "}
        <span className="tabular-nums">
          {HOUSEKEEPING_CSV_HEADER.join(", ")}
        </span>
        . Period is a month as YYYY-MM; metric is one of{" "}
        {HOUSEKEEPING_METRICS.map((m) => m.type).join(", ")}. The whole file is
        rejected if any row is wrong.
      </p>
      <div className="flex items-center gap-4">
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          id="hk-csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
          }}
        />
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Importing…" : "Import CSV"}
        </button>
        <StatusLine status={status} />
      </div>
      {lineErrors.length > 0 && (
        <ul className="list-none space-y-0.5 text-[12.5px]">
          {lineErrors.map((e) => (
            <li key={`${e.line}-${e.message}`}>
              <span className="tabular-nums">Line {e.line}</span>: {e.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Thresholds ────────────────────────────────────────────────────────────

function ThresholdRow({
  metricType,
  metricLabel,
  measure,
  measureLabel,
  current,
  isDefault,
  canManage,
  onStatus,
}: {
  metricType: HousekeepingMetricType;
  metricLabel: string;
  measure: HousekeepingMeasure;
  measureLabel: string;
  current: { amber: number; red: number };
  isDefault: boolean;
  canManage: boolean;
  onStatus: (text: string, error?: boolean) => void;
}) {
  const router = useRouter();
  const [amber, setAmber] = React.useState(String(current.amber));
  const [red, setRed] = React.useState(String(current.red));
  const [busy, setBusy] = React.useState(false);

  async function save() {
    const a = toNumber(amber);
    const r = toNumber(red);
    if (a === null || r === null || a === "invalid" || r === "invalid") {
      onStatus(`${metricLabel}, ${measureLabel}: enter both thresholds.`, true);
      return;
    }
    setBusy(true);
    const res = await saveHousekeepingThreshold({
      metricType,
      measure,
      amber: a,
      red: r,
    });
    setBusy(false);
    if (!res.success) return onStatus(res.error, true);
    onStatus(`Threshold saved: ${metricLabel}, ${measureLabel}.`);
    router.refresh();
  }

  async function reset() {
    setBusy(true);
    const res = await resetHousekeepingThreshold({ metricType, measure });
    setBusy(false);
    if (!res.success) return onStatus(res.error, true);
    onStatus(`Default restored: ${metricLabel}, ${measureLabel}.`);
    router.refresh();
  }

  return (
    <tr className={trClass}>
      <td className="py-2 pr-3">{metricLabel}</td>
      <td className={`py-2 pr-3 ${mutedText}`}>{measureLabel}</td>
      <td className="py-2 pr-3">
        {canManage ? (
          <input
            aria-label={`${metricLabel}, ${measureLabel}, amber from`}
            inputMode="decimal"
            className={`${inputClass} w-28 text-right`}
            value={amber}
            onChange={(e) => setAmber(e.target.value)}
          />
        ) : (
          <span className="tabular-nums">
            {current.amber.toLocaleString("en-IN")}
          </span>
        )}
      </td>
      <td className="py-2 pr-3">
        {canManage ? (
          <input
            aria-label={`${metricLabel}, ${measureLabel}, red from`}
            inputMode="decimal"
            className={`${inputClass} w-28 text-right`}
            value={red}
            onChange={(e) => setRed(e.target.value)}
          />
        ) : (
          <span className="tabular-nums">
            {current.red.toLocaleString("en-IN")}
          </span>
        )}
      </td>
      <td
        className={`py-2 pr-3 text-[11px] tracking-[0.06em] uppercase ${mutedText}`}
      >
        {isDefault ? "Default" : "Bank"}
      </td>
      {canManage && (
        <td className="py-2 whitespace-nowrap">
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={save}
          >
            Save
          </button>{" "}
          {!isDefault && (
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={reset}
            >
              Use default
            </button>
          )}
        </td>
      )}
    </tr>
  );
}

export function HousekeepingThresholds({
  thresholds,
  canManage,
}: {
  thresholds: ThresholdTable;
  canManage: boolean;
}) {
  const [status, show] = useStatus();
  const defaults = defaultThresholds();
  return (
    <div className="space-y-2">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={thClass}>Metric</th>
            <th className={thClass}>Measure</th>
            <th className={thClass}>Amber from</th>
            <th className={thClass}>Red from</th>
            <th className={thClass}>Source</th>
            {canManage && (
              <th className={thClass}>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {HOUSEKEEPING_METRICS.flatMap((def) =>
            def.measures.map((m) => {
              const current = thresholds[def.type][m.measure] ?? m.default;
              const d = defaults[def.type][m.measure];
              const isDefault =
                !!d && d.amber === current.amber && d.red === current.red;
              return (
                <ThresholdRow
                  key={`${def.type}.${m.measure}.${current.amber}.${current.red}`}
                  metricType={def.type}
                  metricLabel={def.label}
                  measure={m.measure}
                  measureLabel={m.label}
                  current={current}
                  isDefault={isDefault}
                  canManage={canManage}
                  onStatus={show}
                />
              );
            }),
          )}
        </tbody>
      </table>
      <StatusLine status={status} />
    </div>
  );
}

export function HousekeepingManagePanel({
  period,
  branches,
  readings,
}: {
  period: string;
  branches: BranchRef[];
  readings: ReadingSnapshot[];
}) {
  return (
    <div className="space-y-6">
      <section aria-labelledby="hk-entry" className="space-y-2">
        <h2 id="hk-entry" className="text-[16px] font-semibold">
          Record readings
        </h2>
        <EntryForm period={period} branches={branches} readings={readings} />
      </section>
      <section aria-labelledby="hk-csv-heading" className="space-y-2">
        <h2 id="hk-csv-heading" className="text-[16px] font-semibold">
          Import from CSV
        </h2>
        <CsvImport />
      </section>
    </div>
  );
}
