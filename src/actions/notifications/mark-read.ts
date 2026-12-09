"use server";

import { z } from "zod";
import { getRequiredSession } from "@/data-access/session";
import {
  markAllInAppNotificationsRead,
  markInAppNotificationRead,
} from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { DASHBOARD_PERMISSIONS } from "@/lib/access-scope";
import { logger } from "@/lib/logger";
import type { AuthSession } from "@/lib/auth";

type Result =
  | { success: true; data: { updated: number } }
  | { success: false; error: string };

/**
 * The bell is personal: any signed-in user may read and clear their own
 * notifications. Same guard as the notification preferences action — every
 * role holds a dashboard:* permission or observation:read.
 */
function canUseNotifications(session: AuthSession) {
  return (
    DASHBOARD_PERMISSIONS.some((permission) =>
      hasPermission(session.user.roles, permission),
    ) || hasPermission(session.user.roles, "observation:read")
  );
}

const IdSchema = z.string().uuid();

/**
 * Mark one of the caller's notifications read. Scoped to the session user and
 * tenant; another user's id updates nothing. Idempotent.
 */
export async function markNotificationRead(id: string): Promise<Result> {
  const session = await getRequiredSession();
  if (!canUseNotifications(session)) {
    return { success: false, error: "Not authorized." };
  }

  const parsed = IdSchema.safeParse(id);
  if (!parsed.success) {
    return { success: false, error: "Invalid notification id." };
  }

  try {
    const updated = await markInAppNotificationRead(session, parsed.data);
    return { success: true, data: { updated } };
  } catch (error) {
    logger.error(
      { error, action: "mark_notification_read", userId: session.user.id },
      "Failed to mark notification read",
    );
    return { success: false, error: "Could not mark the notification read." };
  }
}

/** Mark all of the caller's unread notifications read. */
export async function markAllNotificationsRead(): Promise<Result> {
  const session = await getRequiredSession();
  if (!canUseNotifications(session)) {
    return { success: false, error: "Not authorized." };
  }

  try {
    const updated = await markAllInAppNotificationsRead(session);
    return { success: true, data: { updated } };
  } catch (error) {
    logger.error(
      { error, action: "mark_all_notifications_read", userId: session.user.id },
      "Failed to mark notifications read",
    );
    return { success: false, error: "Could not mark notifications read." };
  }
}
