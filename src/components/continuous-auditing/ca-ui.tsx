"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Shared classes for the continuous-auditing pages (DESIGN.md tokens). */
export const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
export const CELL = "py-2 pr-3 align-top text-[13px]";
export const FIELD_LABEL = "block text-[13px]";
export const FIELD_INPUT =
  "mt-1 block w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const PRIMARY_BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";
export const MUTED = "text-[color:hsl(var(--muted-foreground))]";

const SEVERITY_INK: Record<string, string> = {
  CRITICAL:
    "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]",
  HIGH: "border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]",
  MEDIUM:
    "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--foreground))]",
  LOW: "border-[color:hsl(var(--border))] text-[color:hsl(var(--muted-foreground))]",
};

/** Tag pattern: 11px uppercase bordered box, colour as ink only. */
export function SeverityTag({ severity }: { severity: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-[2px] border px-1.5 py-px text-[11px] tracking-[0.06em] uppercase",
        SEVERITY_INK[severity] ?? SEVERITY_INK.LOW,
      )}
    >
      {severity.toLowerCase()}
    </span>
  );
}

const STATUS_INK: Record<string, string> = {
  OPEN: "text-[color:hsl(var(--destructive))]",
  UNDER_REVIEW: "text-[color:hsl(var(--warning))]",
  EXPLAINED: "text-[color:hsl(var(--success))]",
  ESCALATED: "text-[color:hsl(var(--primary))]",
  CLOSED: "text-[color:hsl(var(--muted-foreground))]",
};

/** State word pattern: 11px uppercase word, never a tinted background. */
export function StateWord({
  status,
  label,
}: {
  status: string;
  label: string;
}) {
  return (
    <span
      className={cn(
        "text-[11px] tracking-[0.06em] uppercase",
        STATUS_INK[status] ?? STATUS_INK.CLOSED,
      )}
    >
      {label}
    </span>
  );
}

const TABS = [
  { href: "/continuous-auditing", label: "Monitoring" },
  { href: "/continuous-auditing/exceptions", label: "Exceptions" },
  { href: "/continuous-auditing/data", label: "Data sources" },
  { href: "/continuous-auditing/rules", label: "Rules" },
];

export function CaSubnav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Continuous auditing"
      className="flex gap-5 border-b border-[color:hsl(var(--border))] text-[13px]"
    >
      {TABS.map((t) => {
        const active =
          t.href === "/continuous-auditing"
            ? pathname === t.href
            : pathname === t.href || pathname.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 pb-2",
              active
                ? "border-[color:hsl(var(--primary))] text-[color:hsl(var(--foreground))]"
                : "border-transparent text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export type StatusTone = "ok" | "error";

/** Status line pattern: bottom-left bordered text for 2.4s. */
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

/** Side panel pattern: fixed right, ink left rule, Escape closes, focus returns. */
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
    const previous = document.activeElement;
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
      if (previous instanceof HTMLElement) previous.focus();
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
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        className="text-[13px] text-[color:hsl(var(--primary))] underline"
      >
        Close
      </button>
      <h2 className="mt-2 text-[17px]">{label}</h2>
      {children}
    </div>
  );
}
