import { formatAmount } from "@/lib/format-amount";

export { formatAmount };

/** Date-only column (stored as UTC midnight) → "12 Sep 2026". */
export function formatDay(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Timestamp → "12 Sep 2026" in India time. */
export function formatStamp(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function formatPct(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(2)}%`;
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
