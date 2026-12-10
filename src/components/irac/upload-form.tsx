"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { importIracLoans } from "@/actions/irac/import-loans";
import { iracTemplateHeader, type IracRowError } from "@/lib/irac-ingest";
import { BUTTON, BUTTON_PRIMARY, INPUT, MUTED } from "./styles";
import { useStatusLine } from "./status-line";

/** Upload a CBS loan export (CSV) for an as-on date. */
export function IracUploadForm() {
  const router = useRouter();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [asOnDate, setAsOnDate] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{
    accepted: number;
    rejected: number;
    errors: IracRowError[];
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const status = useStatusLine();

  function downloadTemplate() {
    const blob = new Blob([iracTemplateHeader() + "\n"], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "irac-cbs-loan-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !asOnDate) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const csvText = await file.text();
    const res = await importIracLoans({
      asOnDate,
      fileName: file.name,
      csvText,
    });
    setBusy(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setResult(res.data);
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
    status.show(`Imported ${res.data.accepted} accounts.`);
    router.refresh();
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 border-b border-[color:hsl(var(--border))] pb-4"
      aria-label="Import CBS loan data"
    >
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-[12.5px]">
          <span className={MUTED}>As-on date</span>
          <input
            type="date"
            required
            value={asOnDate}
            onChange={(e) => setAsOnDate(e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12.5px]">
          <span className={MUTED}>CBS loan export (CSV)</span>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-[13px]"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !file || !asOnDate}
          className={BUTTON_PRIMARY}
        >
          {busy ? "Importing…" : "Import"}
        </button>
        <button type="button" onClick={downloadTemplate} className={BUTTON}>
          Download template
        </button>
      </div>
      <p className={`text-[12.5px] ${MUTED}`}>
        Columns: branch code, account number, product, sanction limit,
        outstanding, overdue since (or DPD), realisable security value, the
        bank&apos;s classification and provision held. Facility type and sector
        are optional (term loan, other).
      </p>
      {error && (
        <p className="text-[13px] text-[color:hsl(var(--destructive))]">
          {error}
        </p>
      )}
      {result && (
        <div className="text-[13px]">
          <p>
            {result.accepted} accounts imported
            {result.rejected > 0 && (
              <>
                ;{" "}
                <span className="text-[color:hsl(var(--warning))]">
                  {result.rejected} rows rejected
                </span>
              </>
            )}
            .
          </p>
          {result.errors.length > 0 && (
            <ul className={`mt-1 list-none text-[12.5px] ${MUTED}`}>
              {result.errors.slice(0, 10).map((e, i) => (
                <li key={i}>
                  Row {e.rowNumber}, {e.field}: {e.message}
                </li>
              ))}
              {result.errors.length > 10 && (
                <li>
                  and {result.errors.length - 10} more, kept on the import
                  record.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      {status.node}
    </form>
  );
}
