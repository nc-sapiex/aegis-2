"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type StatusTone = "ok" | "error";

/** DESIGN.md status line: bottom-left bordered text for 2.4 s. */
export function useStatusLine() {
  const [status, setStatus] = React.useState<{
    text: string;
    tone: StatusTone;
  } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = React.useCallback((text: string, tone: StatusTone = "ok") => {
    setStatus({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(null), 2400);
  }, []);

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const node = status ? (
    <div
      role="status"
      className={cn(
        "fixed bottom-4 left-4 z-50 rounded-[2px] border bg-[color:hsl(var(--background))] px-3 py-1.5 text-[13px]",
        status.tone === "error"
          ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
          : "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--foreground))]",
      )}
    >
      {status.text}
    </div>
  ) : null;

  return { show, node };
}

/** Error list under a form, e.g. CSV row problems. */
export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul
      role="alert"
      className="mt-2 list-disc space-y-0.5 pl-5 text-[12.5px] text-[color:hsl(var(--destructive))]"
    >
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}
