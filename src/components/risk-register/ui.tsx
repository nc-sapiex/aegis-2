"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared pieces for the risk register and audit universe pages, built to
 * DESIGN.md: register rules in ink and border, 2px radius, semantic colour
 * as ink only, side panel with an ink left rule, bottom-left status line.
 */

export const FIELD_LABEL = "mt-3 block text-[13px]";
export const FIELD_INPUT =
  "mt-1 block w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-50";
export const LINK =
  "text-[13px] text-[color:hsl(var(--primary))] underline underline-offset-2";
export const TH =
  "px-1.5 py-2 text-left text-[12px] font-normal text-[color:hsl(var(--muted-foreground))]";
export const TD = "px-1.5 py-2.5 align-top text-[13px]";
export const TABLE =
  "w-full border-collapse border-t border-[color:hsl(var(--foreground))] tabular-nums";
export const HEAD_ROW = "border-b border-[color:hsl(var(--foreground))]";
export const ROW = "border-b border-[color:hsl(var(--border))]";

export type Tone = "muted" | "warning" | "destructive" | "success" | "primary";

const TONE_CLASS: Record<Tone, string> = {
  muted: "text-[color:hsl(var(--muted-foreground))]",
  warning: "text-[color:hsl(var(--warning))]",
  destructive: "text-[color:hsl(var(--destructive))]",
  success: "text-[color:hsl(var(--success))]",
  primary: "text-[color:hsl(var(--primary))]",
};

/** 11px uppercase state word, colour as ink. */
export function StateWord({
  tone,
  children,
}: {
  tone: Tone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "text-[11px] tracking-[0.06em] uppercase",
        TONE_CLASS[tone],
      )}
    >
      {children}
    </span>
  );
}

/** 11px uppercase bordered tag. */
export function Tag({
  tone,
  children,
}: {
  tone: Tone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-block rounded-[2px] border px-1.5 py-px text-[11px] tracking-[0.06em] uppercase",
        TONE_CLASS[tone],
      )}
      style={{ borderColor: "currentColor" }}
    >
      {children}
    </span>
  );
}

export function PageTitle({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 pb-3">
      <div>
        <h1 className="text-[27px] leading-tight">{title}</h1>
        {meta && (
          <p className="mt-1 text-[13px] text-[color:hsl(var(--muted-foreground))]">
            {meta}
          </p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-3">{children}</div>
      )}
    </header>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-8 mb-2 text-[17px]">{children}</h2>;
}

/** Fixed right panel: role=dialog, Escape closes, focus moved in and returned. */
export function SidePanel({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          "button, input, select, textarea, a[href]",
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
      className="fixed top-0 right-0 bottom-0 z-40 w-full max-w-[440px] overflow-y-auto border-l-2 border-[color:hsl(var(--foreground))] bg-[color:hsl(var(--background))] p-4"
    >
      <button ref={closeRef} type="button" onClick={onClose} className={LINK}>
        Close
      </button>
      <h2 className="mt-2 text-[17px]">{label}</h2>
      {children}
    </div>
  );
}

/** Bottom-left bordered status text, cleared after 2.4s. */
export function useStatusLine() {
  const [status, setStatus] = React.useState<{
    text: string;
    error: boolean;
  } | null>(null);
  React.useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 2400);
    return () => clearTimeout(t);
  }, [status]);

  const show = React.useCallback(
    (text: string, error = false) => setStatus({ text, error }),
    [],
  );

  const node = (
    <div aria-live="polite" className="fixed bottom-4 left-4 z-50">
      {status && (
        <p
          className={cn(
            "rounded-[2px] border bg-[color:hsl(var(--background))] px-3 py-1.5 text-[13px]",
            status.error
              ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
              : "border-[color:hsl(var(--border-strong))]",
          )}
        >
          {status.text}
        </p>
      )}
    </div>
  );
  return { show, node };
}

export function formatScore5(value: number | null): string {
  return value === null ? "—" : value.toFixed(2);
}

export function formatDay(value: Date | string | null): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function toDateInput(value: Date | string | null): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toISOString().slice(0, 10);
}

export function humanize(code: string): string {
  const s = code.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
