"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { uploadCaData } from "@/actions/continuous-auditing/upload-data";
import type { DataQualityReport } from "@/lib/ca-data-schemas";
import { useStatusLine } from "./ca-ui";
import { BUTTON, FIELD_INPUT, FIELD_LABEL, MUTED } from "./ca-styles";

export function DataUploadForm({
  domains,
  defaultDate,
}: {
  domains: { value: string; label: string }[];
  /** Pre-filled data date, "YYYY-MM-DD" (the server's today). */
  defaultDate: string;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [domain, setDomain] = React.useState(domains[0]?.value ?? "");
  const [asOfDate, setAsOfDate] = React.useState(defaultDate);
  const [uploading, setUploading] = React.useState(false);
  const [result, setResult] = React.useState<{
    uploadId: string;
    report: DataQualityReport;
  } | null>(null);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      status.show("Choose a CSV file first.", "error");
      return;
    }
    const form = new FormData();
    form.set("domain", domain);
    form.set("asOfDate", asOfDate);
    form.set("file", file);
    setUploading(true);
    const res = await uploadCaData(form);
    setUploading(false);
    if (!res.success) {
      status.show(res.error, "error");
      return;
    }
    setResult(res.data);
    if (fileRef.current) fileRef.current.value = "";
    status.show("Uploaded.");
    router.refresh();
  }

  const r = result?.report;

  return (
    <section aria-labelledby="ca-upload-heading" className="space-y-3">
      <h2 id="ca-upload-heading" className="text-[17px]">
        Upload a dataset
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <label className={FIELD_LABEL}>
          Data domain
          <select
            className={FIELD_INPUT}
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          >
            {domains.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Data as of
          <input
            type="date"
            className={FIELD_INPUT}
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
          />
        </label>
        <label className={`${FIELD_LABEL} md:col-span-2`}>
          CSV file (up to 4.5 MB, 50,000 rows)
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className={FIELD_INPUT}
          />
        </label>
      </div>
      <button
        type="button"
        className={BUTTON}
        disabled={uploading || !domain || !asOfDate}
        onClick={() => void upload()}
      >
        {uploading ? "Validating…" : "Upload and validate"}
      </button>

      {r && result && (
        <div
          aria-live="polite"
          className="border-t border-[color:hsl(var(--border))] pt-2 text-[13px] tabular-nums"
        >
          {r.missingColumns.length > 0 ? (
            <p className="text-[color:hsl(var(--destructive))]">
              Rejected: required columns missing ({r.missingColumns.join(", ")}
              ).
            </p>
          ) : (
            <p>
              {r.validRows} of {r.totalRows} rows accepted · {r.missingCount}{" "}
              missing · {r.invalidCount} invalid · {r.duplicateCount} duplicate
            </p>
          )}
          <Link
            href={`/continuous-auditing/data/${result.uploadId}`}
            className="text-[color:hsl(var(--primary))] underline"
          >
            Open the quality report
          </Link>
          <p className={`mt-1 text-[12.5px] ${MUTED}`}>
            Rules run nightly, or now from the Rules page.
          </p>
        </div>
      )}
      {status.node}
    </section>
  );
}
