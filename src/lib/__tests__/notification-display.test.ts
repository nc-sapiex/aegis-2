import { describe, expect, it } from "vitest";
import {
  bellAriaLabel,
  formatRelativeTime,
  safeNotificationHref,
  unreadBadgeText,
} from "@/lib/notification-display";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("unreadBadgeText", () => {
  it("is empty at zero, the count to 9, then 9+", () => {
    expect(unreadBadgeText(0)).toBeNull();
    expect(unreadBadgeText(-1)).toBeNull();
    expect(unreadBadgeText(1)).toBe("1");
    expect(unreadBadgeText(9)).toBe("9");
    expect(unreadBadgeText(10)).toBe("9+");
    expect(unreadBadgeText(250)).toBe("9+");
  });
});

describe("bellAriaLabel", () => {
  it("carries the real count, never a template placeholder", () => {
    expect(bellAriaLabel(0)).toBe("Notifications, none unread");
    expect(bellAriaLabel(3)).toBe("Notifications, 3 unread");
    // The badge caps at 9+, the accessible name does not.
    expect(bellAriaLabel(42)).toBe("Notifications, 42 unread");
    expect(bellAriaLabel(5)).not.toContain("{count}");
  });
});

describe("formatRelativeTime", () => {
  it.each([
    [ago(10_000), "just now"],
    [new Date(NOW.getTime() + 60_000), "just now"],
    [ago(5 * 60_000), "5 min ago"],
    [ago(3 * 3_600_000), "3 h ago"],
    [ago(30 * 3_600_000), "yesterday"],
    [ago(3 * 86_400_000), "3 days ago"],
  ])("%s → %s", (date, expected) => {
    expect(formatRelativeTime(date, NOW)).toBe(expected);
  });

  it("shows the date from a week on", () => {
    expect(formatRelativeTime(ago(10 * 86_400_000), NOW)).toMatch(/2026/);
  });

  it("accepts ISO strings and ignores garbage", () => {
    expect(formatRelativeTime("2026-12-09T11:55:00.000Z", NOW)).toBe(
      "5 min ago",
    );
    expect(formatRelativeTime("nope", NOW)).toBe("");
  });
});

describe("safeNotificationHref", () => {
  it("follows only app-relative paths", () => {
    expect(safeNotificationHref("/findings/1")).toBe("/findings/1");
    expect(safeNotificationHref("//evil.example")).toBeNull();
    expect(safeNotificationHref("https://evil.example")).toBeNull();
    expect(safeNotificationHref(null)).toBeNull();
  });
});
