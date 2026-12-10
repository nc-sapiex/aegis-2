/**
 * Display rules for the top-bar notification bell. Pure: the clock is an
 * argument.
 */
import { formatDate } from "@/lib/utils";

/** Badge text: nothing at zero, the count up to 9, then "9+". */
export function unreadBadgeText(unread: number): string | null {
  if (!Number.isFinite(unread) || unread <= 0) return null;
  return unread > 9 ? "9+" : String(Math.floor(unread));
}

/** Accessible name for the bell button, with the real count. */
export function bellAriaLabel(unread: number): string {
  if (!Number.isFinite(unread) || unread <= 0) {
    return "Notifications, none unread";
  }
  const n = Math.floor(unread);
  return `Notifications, ${n} unread`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "just now", "5 min ago", "3 h ago", "2 days ago", then the date
 * (12 Sep 2026) from a week on. Future timestamps (clock skew) read as
 * "just now".
 */
export function formatRelativeTime(value: Date | string, now: Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  const diff = now.getTime() - date.getTime();
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  const days = Math.floor(diff / DAY);
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  return formatDate(date);
}

/** Only app-relative links are followed from a notification. */
export function safeNotificationHref(href: string | null | undefined) {
  return typeof href === "string" &&
    href.startsWith("/") &&
    !href.startsWith("//")
    ? href
    : null;
}
