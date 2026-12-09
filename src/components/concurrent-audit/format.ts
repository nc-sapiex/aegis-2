/** "09 Dec 2026, 14:32 IST" — escalation timestamps are shown in bank time. */
export function formatTimestamp(isoString: string): string {
  const text = new Date(isoString).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
  return `${text} IST`;
}
