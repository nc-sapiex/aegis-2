"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { completeQaCycle } from "@/actions/quality/complete-cycle";
import { useStatusLine } from "./status-line";
import { q } from "./styles";

export function CompleteCycleForm({
  cycleId,
  unrated,
}: {
  cycleId: string;
  unrated: number;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [summary, setSummary] = React.useState("");
  const [pending, setPending] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await completeQaCycle({
      cycleId,
      summary: summary || undefined,
    });
    setPending(false);
    if (!result.success) {
      show(result.error, "error");
      return;
    }
    show("Cycle completed.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="flex flex-col gap-1">
        <span className={q.label}>Assessor&apos;s summary (optional)</span>
        <textarea
          className={cn(q.control, "min-h-[72px]")}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          maxLength={4000}
        />
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className={q.primaryButton}
          disabled={pending || unrated > 0}
        >
          {pending ? "Completing…" : "Complete cycle"}
        </button>
        {unrated > 0 && (
          <span className={cn("text-[12.5px]", q.muted)}>
            {unrated} criteria still to rate. Completing freezes the ratings.
          </span>
        )}
      </div>
      {node}
    </form>
  );
}
