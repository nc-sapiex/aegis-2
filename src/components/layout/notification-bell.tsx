"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Bell } from "@/lib/icons";
import { cn } from "@/lib/utils";
import {
  bellAriaLabel,
  formatRelativeTime,
  safeNotificationHref,
  unreadBadgeText,
} from "@/lib/notification-display";
import {
  markAllNotificationsRead,
  markNotificationRead,
} from "@/actions/notifications/mark-read";

/** One bell row as GET /api/notifications serialises it. */
type BellItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

type BellPage = {
  unreadCount: number;
  items: BellItem[];
  nextCursor: string | null;
};

const POLL_MS = 60_000;

async function fetchPage(cursor?: string): Promise<BellPage | null> {
  try {
    const url = cursor
      ? `/api/notifications?cursor=${encodeURIComponent(cursor)}`
      : "/api/notifications";
    const res = await fetch(url, { cache: "no-store" });
    // 401/403/500: keep what is on screen and try again on the next poll.
    if (!res.ok) return null;
    return (await res.json()) as BellPage;
  } catch {
    return null;
  }
}

/**
 * Top-bar notification bell (spec 2026-12-09 §3).
 *
 * Polls every 60 s and when the window regains focus. The popover lists the
 * newest 20 with "Show older" for the rest; a click marks the row read and
 * opens its link. Mark-read is optimistic and never blocks navigation; the
 * next poll corrects any drift.
 */
export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<BellItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // True once "Show older" has appended a page: a poll then merges new rows
  // in at the top instead of collapsing the list back to the first page.
  const olderLoaded = useRef(false);

  const refresh = useCallback(async () => {
    const page = await fetchPage();
    if (!page) return;
    setNow(new Date());
    setUnread(page.unreadCount);
    setLoaded(true);
    if (!olderLoaded.current) {
      setItems(page.items);
      setNextCursor(page.nextCursor);
      return;
    }
    setItems((prev) => {
      const fresh = new Set(page.items.map((i) => i.id));
      const oldestFresh = page.items.at(-1)?.createdAt;
      return [
        ...page.items,
        ...prev.filter(
          (i) =>
            !fresh.has(i.id) && (!oldestFresh || i.createdAt <= oldestFresh),
        ),
      ];
    });
  }, []);

  useEffect(() => {
    // First load deferred a tick so the effect body only subscribes.
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) void refresh();
  }

  async function showOlder() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const page = await fetchPage(nextCursor);
    setLoadingOlder(false);
    if (!page) return;
    olderLoaded.current = true;
    setUnread(page.unreadCount);
    setItems((prev) => {
      const seen = new Set(prev.map((i) => i.id));
      return [...prev, ...page.items.filter((i) => !seen.has(i.id))];
    });
    setNextCursor(page.nextCursor);
  }

  function openItem(item: BellItem) {
    if (!item.readAt) {
      const readAt = new Date().toISOString();
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, readAt } : i)),
      );
      setUnread((n) => Math.max(0, n - 1));
      void markNotificationRead(item.id).catch(() => undefined);
    }
    const href = safeNotificationHref(item.href);
    if (href) {
      setOpen(false);
      router.push(href);
    }
  }

  async function markAll() {
    const readAt = new Date().toISOString();
    setItems((prev) => prev.map((i) => (i.readAt ? i : { ...i, readAt })));
    setUnread(0);
    const result = await markAllNotificationsRead().catch(() => null);
    if (!result?.success) void refresh();
  }

  const badge = unreadBadgeText(unread);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-10 w-10 md:h-8 md:w-8"
          aria-label={bellAriaLabel(unread)}
        >
          <Bell className="h-4 w-4" />
          {badge && (
            <span
              aria-hidden="true"
              data-testid="notification-badge"
              className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 min-w-4 rounded-[2px] px-1 text-center text-[11px] leading-4 font-medium tabular-nums"
            >
              {badge}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Notifications"
        className="border-foreground w-[22rem] max-w-[calc(100vw-2rem)] rounded-[2px] p-0 shadow-none"
      >
        <div className="border-foreground flex items-baseline justify-between border-b px-3 py-2.5">
          <h2 className="text-[13px] font-medium">Notifications</h2>
          {unread > 0 && (
            <button
              type="button"
              onClick={markAll}
              className="text-primary focus-visible:outline-primary text-[13px] underline underline-offset-2 focus-visible:outline-2"
            >
              Mark all read
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="text-muted-foreground px-3 py-6 text-[13px]">
            {loaded ? "No notifications yet." : "Loading notifications…"}
          </p>
        ) : (
          <ul className="max-h-[26rem] overflow-y-auto">
            {items.map((item) => {
              const isUnread = !item.readAt;
              return (
                <li key={item.id} className="border-b last:border-b-0">
                  <button
                    type="button"
                    onClick={() => openItem(item)}
                    className="hover:bg-muted focus-visible:outline-primary flex w-full gap-2.5 px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                        isUnread ? "bg-primary" : "bg-transparent",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block text-sm leading-snug",
                          isUnread ? "font-medium" : "text-foreground",
                        )}
                      >
                        {isUnread && <span className="sr-only">Unread: </span>}
                        {item.title}
                      </span>
                      {item.body && (
                        <span className="text-muted-foreground mt-0.5 block text-[13px] leading-snug">
                          {item.body}
                        </span>
                      )}
                      <time
                        dateTime={item.createdAt}
                        className="text-muted-foreground mt-0.5 block text-[12.5px] tabular-nums"
                      >
                        {formatRelativeTime(item.createdAt, now)}
                      </time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {nextCursor && (
          <div className="border-t px-3 py-2">
            <button
              type="button"
              onClick={showOlder}
              disabled={loadingOlder}
              className="text-primary focus-visible:outline-primary text-[13px] underline underline-offset-2 focus-visible:outline-2 disabled:opacity-60"
            >
              {loadingOlder ? "Loading…" : "Show older"}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
