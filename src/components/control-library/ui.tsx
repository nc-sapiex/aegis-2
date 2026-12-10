"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export { formatRate, humanize, rateInk } from "./format";

/**
 * Shared primitives for the control library pages, following DESIGN.md:
 * register tables with ink rules, state words, a fixed side panel and a
 * bottom-left status line. No cards, no toasts, no tinted state.
 */

export const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
export const CELL = "py-2 pr-3 align-top text-[13px]";
export const FIELD_LABEL = "mt-3 block text-[13px]";
export const FIELD_INPUT =
  "mt-1 block w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const PRIMARY_BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--primary))] bg-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary-foreground))] disabled:opacity-40";
export const SECONDARY_BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const LINK_BUTTON =
  "text-[13px] text-[color:hsl(var(--primary))] underline disabled:opacity-40";
export const TAG =
  "inline-block rounded-[2px] border px-1.5 py-0.5 text-[11px] uppercase tracking-[0.06em]";

export type StatusTone = "ok" | "error";

/** Bottom-left status line, 2.4s (DESIGN.md "Status line"). */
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

/** Fixed right side panel with an ink left rule; Escape closes, focus returns. */
export function SidePanel({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed top-0 right-0 bottom-0 z-40 w-full max-w-[480px] overflow-y-auto border-l-2 border-[color:hsl(var(--foreground))] bg-[color:hsl(var(--background))] p-4"
    >
      <div className="flex items-center justify-between border-b border-[color:hsl(var(--border))] pb-2">
        <h2 className="text-[16px] font-medium">{label}</h2>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className={LINK_BUTTON}
        >
          Close
        </button>
      </div>
      {children}
    </div>
  );
}

/** State word for a work-program conclusion. */
export function ConclusionWord({ result }: { result: string | null }) {
  if (result === "EFFECTIVE") {
    return (
      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--success))] uppercase">
        Effective
      </span>
    );
  }
  if (result === "INEFFECTIVE" || result === "PARTIALLY_EFFECTIVE") {
    return (
      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--destructive))] uppercase">
        Ineffective
      </span>
    );
  }
  if (result === "NOT_TESTED") {
    return (
      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
        Not tested
      </span>
    );
  }
  return (
    <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
      No conclusion
    </span>
  );
}
