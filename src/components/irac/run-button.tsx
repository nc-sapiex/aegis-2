"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { runIrac } from "@/actions/irac/run-irac";
import { BUTTON_PRIMARY } from "./styles";
import { useStatusLine } from "./status-line";

export function IracRunButton({ importId }: { importId: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const status = useStatusLine();

  async function run() {
    setBusy(true);
    const res = await runIrac({ importId });
    setBusy(false);
    if (!res.success) {
      status.show(res.error, "error");
      return;
    }
    router.push(`/irac/runs/${res.data.runId}`);
  }

  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className={BUTTON_PRIMARY}
      >
        {busy ? "Running…" : "Run"}
      </button>
      {status.node}
    </>
  );
}
