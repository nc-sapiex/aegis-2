import "server-only";
import type { Prisma } from "@/generated/prisma/client";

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
