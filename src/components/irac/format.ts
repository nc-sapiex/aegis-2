import { formatIsoDate } from "@/lib/irac-engine";

/** A timestamp as an Indian calendar date and time ("9 Dec 2026, 14:05 IST"). */
export function formatIstTimestamp(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000).toISOString();
  return `${formatIsoDate(ist.slice(0, 10))}, ${ist.slice(11, 16)} IST`;
}
