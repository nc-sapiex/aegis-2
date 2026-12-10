"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Shared register styling for the IS audit pages (DESIGN.md: Register, Tag, Side panel, Status line). */
export const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
export const CELL = "py-2 pr-3 align-top text-[13px]";
export const MUTED = "text-[color:hsl(var(--muted-foreground))]";
export const ROW = "border-b border-[color:hsl(var(--border))]";
export const TABLE_HEAD = "border-b border-[color:hsl(var(--foreground))]";
export const FIELD_LABEL = "mt-3 block text-[13px]";
export const FIELD_INPUT =
  "mt-1 block w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const PRIMARY_BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";
export const LINK_BUTTON =
  "text-[13px] text-[color:hsl(var(--primary))] underline disabled:opacity-40";

const TONE_INK: Record<string, string> = {
  CRITICAL:
    "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]",
  HIGH: "border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]",
  NOT_MET:
    "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]",
  UNSATISFACTORY:
    "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]",
  NON_COMPLIANT:
    "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]",
  PARTIAL:
    "border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]",
  PARTIALLY_MET:
    "border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]",
  NEEDS_IMPROVEMENT:
    "border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]",
  MET: "border-[color:hsl(var(--success))] text-[color:hsl(var(--success))]",
  SATISFACTORY:
    "border-[color:hsl(var(--success))] text-[color:hsl(var(--success))]",
  COMPLIANT:
    "border-[color:hsl(var(--success))] text-[color:hsl(var(--success))]",
};

/** 11px uppercase bordered tag; semantic colour as ink only. */
export function Tag({ value, label }: { value: string; label?: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-[2px] border px-1.5 py-0.5 text-[11px] tracking-[0.06em] uppercase",
        TONE_INK[value] ??
          "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]",
      )}
    >
      {label ?? value.replace(/_/g, " ").toLowerCase()}
    </span>
  );
}

/** "12 Sep 2026", or an em dash. */
export function formatDay(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Value for an <input type="date">. */
export function toDateInput(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().slice(0, 10);
}

export function formatPercent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

export type StatusTone = "ok" | "error";

/** Bottom-left status line, 2.4s (DESIGN.md). */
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

/** Fixed right side panel: ink left rule, Escape closes, focus returned. */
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
  const previouslyFocused = React.useRef<Element | null>(null);

  React.useEffect(() => {
    previouslyFocused.current = document.activeElement;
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
      if (previouslyFocused.current instanceof HTMLElement) {
        previouslyFocused.current.focus();
      }
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed top-0 right-0 bottom-0 z-40 w-[440px] max-w-full overflow-y-auto border-l-2 border-[color:hsl(var(--foreground))] bg-[color:hsl(var(--background))] p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[17px]">{label}</h2>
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

/** Yes / No / Not known select for a tri-state factor. */
export function TriStateSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: boolean | null;
  onChange: (value: boolean | null) => void;
}) {
  return (
    <label htmlFor={id} className={FIELD_LABEL}>
      {label}
      <select
        id={id}
        className={FIELD_INPUT}
        value={value === null ? "" : value ? "yes" : "no"}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : e.target.value === "yes")
        }
      >
        <option value="">Not known</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </label>
  );
}
