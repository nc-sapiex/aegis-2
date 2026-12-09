"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { promoteObservationToIssue } from "@/actions/issues/issues";
import * as s from "./styles";

/**
 * Observation-page panel: the linked issue when there is one, otherwise a
 * "Promote to issue" button for issue:manage holders.
 */
export function PromoteToIssue({
  observationId,
  linkedIssue,
  canPromote,
}: {
  observationId: string;
  linkedIssue: { id: string; issueCode: string | null } | null;
  canPromote: boolean;
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  if (linkedIssue) {
    return (
      <p className="border-t border-[color:hsl(var(--border))] pt-2 text-[13px]">
        <span className={s.muted}>Tracked as issue </span>
        <Link href={`/issues/${linkedIssue.id}`} className={s.link}>
          {linkedIssue.issueCode ?? "view issue"}
        </Link>
      </p>
    );
  }
  if (!canPromote) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-[color:hsl(var(--border))] pt-2">
      <button
        type="button"
        disabled={pending}
        className={s.button}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await promoteObservationToIssue({ observationId });
            if (!result.success) {
              setError(result.error);
              return;
            }
            router.push(`/issues/${result.data.id}`);
          });
        }}
      >
        {pending ? "Promoting…" : "Promote to issue"}
      </button>
      <span className={s.meta}>
        Tracks remediation in the issue register with action plans and
        milestones.
      </span>
      {error && (
        <p
          role="alert"
          className="w-full text-[13px] text-[color:hsl(var(--destructive))]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
