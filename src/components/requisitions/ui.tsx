"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import {
  statusWord,
  type RequisitionItemStatus,
} from "@/lib/requisition-rules";

/**
 * Small shared pieces for the requisition pages, in DESIGN.md's vocabulary:
 * bordered 2px buttons, underlined text links, state words as ink, and the
 * bottom-left status line instead of toasts.
 */

export const buttonClass =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";

export const primaryButtonClass =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";

export const linkClass =
  "text-[13px] text-[color:hsl(var(--primary))] underline disabled:opacity-40";

export const inputClass =
  "w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px] text-[color:hsl(var(--foreground))]";

export const labelClass =
  "block text-[12.5px] text-[color:hsl(var(--muted-foreground))]";

const STATE_TONE: Record<RequisitionItemStatus, string> = {
  REQUESTED: "text-[color:hsl(var(--muted-foreground))]",
  SUBMITTED: "text-[color:hsl(var(--primary))]",
  ACCEPTED: "text-[color:hsl(var(--success))]",
  NOT_AVAILABLE: "text-[color:hsl(var(--muted-foreground))]",
  RETURNED: "text-[color:hsl(var(--warning))]",
};

/** 11px uppercase state word, under the item number. */
export function StateWord({ status }: { status: RequisitionItemStatus }) {
  return (
    <span
      className={cn(
        "block text-[11px] tracking-[0.06em] uppercase",
        STATE_TONE[status],
      )}
    >
      {statusWord(status)}
    </span>
  );
}

export type StatusTone = "ok" | "error";

/** Bottom-left status line, 2.4s. One message at a time. */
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

  const line = status ? (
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

  return { show, line };
}

/** Item number in the code column: 01, 02 … */
export function itemCode(sortOrder: number): string {
  return String(sortOrder).padStart(2, "0");
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Register header: code | item | right-hand column. Ink rules top and bottom. */
export function RegisterHeader({ right }: { right: string }) {
  return (
    <div className="grid grid-cols-[64px_1fr_auto] gap-4 border-y border-[color:hsl(var(--foreground))] px-1.5 py-2 text-[12px] text-[color:hsl(var(--muted-foreground))]">
      <span>No.</span>
      <span>Item</span>
      <span className="text-right">{right}</span>
    </div>
  );
}
