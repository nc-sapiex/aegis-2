import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthSession as Session } from "@/lib/auth";
import { prismaForTenant } from "./prisma";

/**
 * In-app notification rows for the top-bar bell.
 *
 * Writes take the caller's transaction so the bell row commits or rolls back
 * with the event that caused it (and with the email queue row, when there is
 * one). Email preferences never suppress these rows.
 *
 * InAppNotification is not an audited table, so any transaction works: inside
 * withAuditedMutation pass its `tx`; job code passes its own `tx`.
 *
 * Spec: docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md §3.
 */
export type InAppNotificationInput = {
  tenantId: string;
  recipientId: string;
  /** NotificationType value or a dotted event name, e.g. "annual_plan.submitted". */
  type: string;
  title: string;
  body?: string | null;
  /** App-relative link opened when the notification is clicked. */
  href?: string | null;
};

export async function createInAppNotification(
  tx: Prisma.TransactionClient,
  input: InAppNotificationInput,
) {
  return tx.inAppNotification.create({
    data: {
      tenantId: input.tenantId,
      recipientId: input.recipientId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
    },
  });
}

export async function createInAppNotifications(
  tx: Prisma.TransactionClient,
  inputs: InAppNotificationInput[],
) {
  if (inputs.length === 0) return { count: 0 };
  return tx.inAppNotification.createMany({
    data: inputs.map((input) => ({
      tenantId: input.tenantId,
      recipientId: input.recipientId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
    })),
  });
}

// ─── Reads and read-state, for the session user only ──────────────────────

/** Rows per bell page. */
export const IN_APP_PAGE_SIZE = 20;

export type InAppNotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export type InAppNotificationPage = {
  unreadCount: number;
  items: InAppNotificationItem[];
  /** Pass back as `cursor` for the next older page; null on the last page. */
  nextCursor: string | null;
};

/**
 * The session user's newest notifications, plus their unread count.
 *
 * `cursor` is the id of the last row of the previous page. It is resolved
 * against the session user's own rows first, so another user's id yields an
 * empty page rather than a position in someone else's list.
 */
export async function listInAppNotifications(
  session: Session,
  options: { cursor?: string | null } = {},
): Promise<InAppNotificationPage> {
  const tenantId = session.user.tenantId;
  const recipientId = session.user.id;
  const db = prismaForTenant(tenantId);

  let before: Prisma.InAppNotificationWhereInput = {};
  if (options.cursor) {
    const anchor = await db.inAppNotification.findFirst({
      where: { id: options.cursor, tenantId, recipientId },
      select: { id: true, createdAt: true },
    });
    if (!anchor) {
      const unreadCount = await db.inAppNotification.count({
        where: { tenantId, recipientId, readAt: null },
      });
      return { unreadCount, items: [], nextCursor: null };
    }
    before = {
      OR: [
        { createdAt: { lt: anchor.createdAt } },
        { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ],
    };
  }

  const [rows, unreadCount] = await Promise.all([
    db.inAppNotification.findMany({
      where: { tenantId, recipientId, ...before },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: IN_APP_PAGE_SIZE + 1,
      select: {
        id: true,
        tenantId: true,
        recipientId: true,
        type: true,
        title: true,
        body: true,
        href: true,
        readAt: true,
        createdAt: true,
      },
    }),
    db.inAppNotification.count({
      where: { tenantId, recipientId, readAt: null },
    }),
  ]);

  // Step 4: runtime assertion — every row is this tenant's and this user's.
  for (const row of rows) {
    if (row.tenantId !== tenantId || row.recipientId !== recipientId) {
      console.error("CRITICAL: mismatch in listInAppNotifications", {
        expectedTenant: tenantId,
        receivedTenant: row.tenantId,
      });
      throw new Error("Data isolation violation detected");
    }
  }

  const page = rows.slice(0, IN_APP_PAGE_SIZE);
  return {
    unreadCount,
    items: page.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      href: row.href,
      readAt: row.readAt,
      createdAt: row.createdAt,
    })),
    nextCursor:
      rows.length > IN_APP_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * Mark one of the session user's notifications read. Idempotent: an id that
 * is already read, or is not theirs, updates nothing and is not an error.
 */
export async function markInAppNotificationRead(
  session: Session,
  id: string,
): Promise<number> {
  const tenantId = session.user.tenantId;
  const result = await prismaForTenant(
    tenantId,
  ).inAppNotification.updateMany({
    where: { id, tenantId, recipientId: session.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}

/** Mark every unread notification of the session user read. */
export async function markAllInAppNotificationsRead(
  session: Session,
): Promise<number> {
  const tenantId = session.user.tenantId;
  const result = await prismaForTenant(
    tenantId,
  ).inAppNotification.updateMany({
    where: { tenantId, recipientId: session.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}
