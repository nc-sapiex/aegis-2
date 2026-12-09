import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRequiredSession } from "@/data-access/session";
import { listInAppNotifications } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import { DASHBOARD_PERMISSIONS } from "@/lib/access-scope";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const CursorSchema = z.string().uuid();

/**
 * GET /api/notifications?cursor=<id>
 *
 * The session user's bell: unread count and the newest 20 notifications, or
 * the 20 older than `cursor`. Recipient and tenant come from the session only.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getRequiredSession();
    const allowed =
      DASHBOARD_PERMISSIONS.some((permission) =>
        hasPermission(session.user.roles, permission),
      ) || hasPermission(session.user.roles, "observation:read");
    if (!allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rawCursor = request.nextUrl.searchParams.get("cursor");
    let cursor: string | null = null;
    if (rawCursor) {
      const parsed = CursorSchema.safeParse(rawCursor);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
      }
      cursor = parsed.data;
    }

    const page = await listInAppNotifications(session, { cursor });
    return NextResponse.json(page, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.includes("NEXT_REDIRECT")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    logger.error(
      { error, action: "list_notifications" },
      "Notifications API error",
    );
    return NextResponse.json(
      { error: "Failed to load notifications" },
      { status: 500 },
    );
  }
}
