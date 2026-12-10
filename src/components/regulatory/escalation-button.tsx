"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { runRegulatoryEscalation } from "@/actions/regulatory/escalation";
import { StatusLine, useStatusLine } from "./status-line";
import { buttonPlain } from "./ui";

/** Runs the ageing escalation check now and reports what was sent. */
export function EscalationButton() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const { status, show } = useStatusLine();

  return (
    <>
      <button
        type="button"
        className={buttonPlain}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await runRegulatoryEscalation();
            if (!result.success) {
              show(result.error, "error");
              return;
            }
            show(
              result.data.escalated === 0
                ? "No new escalations due."
                : `Escalated ${result.data.escalated} para${result.data.escalated === 1 ? "" : "s"}; ${result.data.notifications} notification${result.data.notifications === 1 ? "" : "s"} sent.`,
            );
            router.refresh();
          })
        }
      >
        {pending ? "Checking…" : "Run escalation check"}
      </button>
      <StatusLine status={status} />
    </>
  );
}
