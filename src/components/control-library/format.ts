/**
 * Display helpers shared by the control library's server and client
 * components. Plain functions, no React, so either side may import them.
 */

/** Humanise an UPPER_SNAKE code for display: "CASH_OPS" → "Cash ops". */
export function humanize(code: string): string {
  const s = code.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** 0.8333 → "83%"; null → "—". */
export function formatRate(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

/** Ink colour for a pass rate: success at 80%+, destructive under 50%, else warning. */
export function rateInk(rate: number | null): string {
  if (rate === null) return "text-[color:hsl(var(--muted-foreground))]";
  if (rate >= 0.8) return "text-[color:hsl(var(--success))]";
  if (rate < 0.5) return "text-[color:hsl(var(--destructive))]";
  return "text-[color:hsl(var(--warning))]";
}
