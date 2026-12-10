"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/** DESIGN.md status line: bottom-left bordered text for 2.4s, not a toast. */
export function useStatusLine() {
  const [status, setStatus] = React.useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const show = React.useCallback((text: string, error = false) => {
    setStatus({ text, error });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(null), 2400);
  }, []);
  const node = status ? (
    <div
      role="status"
      className={cn(
        "fixed bottom-4 left-4 z-50 rounded-[2px] border bg-[color:hsl(var(--background))] px-3 py-1.5 text-[13px]",
        status.error
          ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
          : "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--foreground))]",
      )}
    >
      {status.text}
    </div>
  ) : null;
  return { show, node };
}

/**
 * Run a server action from a form: shows the result on the status line and
 * refreshes the route on success.
 */
export function useGovernanceAction() {
  const { show, node } = useStatusLine();
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const run = React.useCallback(
    (
      action: () => Promise<
        { success: true } | { success: false; error: string }
      >,
      okText: string,
      onOk?: () => void,
    ) => {
      startTransition(async () => {
        const result = await action();
        if (result.success) {
          show(okText);
          onOk?.();
          router.refresh();
        } else {
          show(result.error, true);
        }
      });
    },
    [show, router],
  );
  return { run, pending, statusNode: node };
}
