"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createQaCycle } from "@/actions/quality/create-cycle";
import { useStatusLine } from "./status-line";
import { q } from "./styles";

export function NewCycleForm({ defaultYear }: { defaultYear: number }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [kind, setKind] = React.useState<
    "INTERNAL_ANNUAL" | "EXTERNAL_PERIODIC"
  >("INTERNAL_ANNUAL");
  const [year, setYear] = React.useState(defaultYear);
  const [assessor, setAssessor] = React.useState("");
  const [pending, setPending] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await createQaCycle({
      kind,
      fiscalYear: year,
      externalAssessor: kind === "EXTERNAL_PERIODIC" ? assessor : undefined,
    });
    setPending(false);
    if (!result.success) {
      show(result.error, "error");
      return;
    }
    show("Cycle opened.");
    router.push(`/quality/cycles/${result.data.id}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1">
        <span className={q.label}>Cycle</span>
        <select
          className={q.control}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="INTERNAL_ANNUAL">
            Annual internal self-assessment
          </option>
          <option value="EXTERNAL_PERIODIC">External quality review</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={q.label}>Fiscal year</span>
        <select
          className={q.control}
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          {[defaultYear - 1, defaultYear, defaultYear + 1].map((y) => (
            <option key={y} value={y}>
              FY {y}-{String(y + 1).slice(2)}
            </option>
          ))}
        </select>
      </label>
      {kind === "EXTERNAL_PERIODIC" && (
        <label className="flex flex-col gap-1">
          <span className={q.label}>External assessor</span>
          <input
            className={q.control}
            value={assessor}
            onChange={(e) => setAssessor(e.target.value)}
            maxLength={200}
          />
        </label>
      )}
      <button type="submit" disabled={pending} className={q.primaryButton}>
        {pending ? "Opening…" : "Open cycle"}
      </button>
      {node}
    </form>
  );
}
