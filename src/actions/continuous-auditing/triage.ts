"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { hasPermission, Role } from "@/lib/permissions";
import {
  appendNote,
  planBulkTransition,
  DATA_EXCEPTION_STATUS_LABEL,
} from "@/lib/ca-exception-workflow";
import { formatDate } from "@/lib/utils";
import { logger } from "@/lib/logger";
import {
  AddExceptionNoteSchema,
  AssignExceptionsSchema,
  ChangeExceptionStatusSchema,
} from "./schemas";
import { continuousAuditingEnabled, MODULE_OFF_ERROR } from "./guard";

type Result<T> = { success: true; data: T } | { success: false; error: string };
type Session = Awaited<ReturnType<typeof getRequiredSession>>;

async function guard(): Promise<
  { ok: true; session: Session } | { ok: false; error: string }
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "ca:triage")) {
    return {
      ok: false,
      error: "You do not have permission to triage exceptions.",
    };
  }
  if (!(await continuousAuditingEnabled(session.user.tenantId))) {
    return { ok: false, error: MODULE_OFF_ERROR };
  }
  return { ok: true, session };
}

function noteLine(session: Session, text: string) {
  return {
    date: formatDate(new Date()),
    author: session.user.name || "User",
    text,
  };
}

/** Bulk status change. Rows that may not move are skipped and reported. */
export async function changeExceptionStatus(input: {
  ids: string[];
  to: string;
  note?: string;
}): Promise<
  Result<{ updated: number; skipped: { id: string; reason: string }[] }>
> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = ChangeExceptionStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const { ids, to, note } = parsed.data;
  const tenantId = g.session.user.tenantId;

  try {
    const data = await withAuditedMutation(
      userActor(g.session),
      "data_exception.status_changed",
      async (tx) => {
        const rows = await tx.dataException.findMany({
          where: { tenantId, id: { in: ids } },
          select: { id: true, status: true, notes: true },
        });
        const plan = planBulkTransition(rows, to, note);
        const missing = ids.filter((id) => !rows.some((r) => r.id === id));
        const now = new Date();
        for (const row of rows.filter((r) => plan.apply.includes(r.id))) {
          await tx.dataException.updateMany({
            where: { id: row.id, tenantId },
            data: {
              status: to,
              statusChangedAt: now,
              statusChangedById: g.session.user.id,
              notes: note
                ? appendNote(
                    row.notes,
                    noteLine(
                      g.session,
                      `${DATA_EXCEPTION_STATUS_LABEL[to]}: ${note}`,
                    ),
                  )
                : row.notes,
            },
          });
        }
        return {
          updated: plan.apply.length,
          skipped: [
            ...plan.skipped,
            ...missing.map((id) => ({ id, reason: "Not found." })),
          ],
        };
      },
    );
    revalidatePath("/continuous-auditing", "layout");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "ca_change_status", tenantId },
      "Exception status change failed",
    );
    return { success: false, error: "Could not change the status." };
  }
}

/** Assign (or unassign) exceptions; the assignee is told in the bell. */
export async function assignExceptions(input: {
  ids: string[];
  assigneeId: string | null;
}): Promise<Result<{ updated: number }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = AssignExceptionsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const { ids, assigneeId } = parsed.data;
  const tenantId = g.session.user.tenantId;

  try {
    const data = await withAuditedMutation(
      userActor(g.session),
      "data_exception.assigned",
      async (tx) => {
        if (assigneeId) {
          const assignee = await tx.user.findFirst({
            where: { id: assigneeId, tenantId, status: "ACTIVE" },
            select: { id: true, roles: true },
          });
          if (
            !assignee ||
            !hasPermission(assignee.roles as Role[], "ca:triage")
          ) {
            throw new Error("The assignee cannot triage exceptions.");
          }
        }
        const res = await tx.dataException.updateMany({
          where: { tenantId, id: { in: ids } },
          data: { assigneeId },
        });
        if (assigneeId && assigneeId !== g.session.user.id && res.count > 0) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: assigneeId,
            type: "ca.exception_assigned",
            title: `${res.count} data exception${res.count === 1 ? "" : "s"} assigned to you`,
            body: `Assigned by ${g.session.user.name || "a colleague"}.`,
            href: `/continuous-auditing/exceptions?assignee=${assigneeId}`,
          });
        }
        return { updated: res.count };
      },
    );
    revalidatePath("/continuous-auditing/exceptions");
    return { success: true, data };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not assign.";
    logger.error({ error, action: "ca_assign", tenantId }, message);
    return { success: false, error: message };
  }
}

export async function addExceptionNote(input: {
  ids: string[];
  note: string;
}): Promise<Result<{ updated: number }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = AddExceptionNoteSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const tenantId = g.session.user.tenantId;
  try {
    const data = await withAuditedMutation(
      userActor(g.session),
      "data_exception.noted",
      async (tx) => {
        const rows = await tx.dataException.findMany({
          where: { tenantId, id: { in: parsed.data.ids } },
          select: { id: true, notes: true },
        });
        for (const row of rows) {
          await tx.dataException.updateMany({
            where: { id: row.id, tenantId },
            data: {
              notes: appendNote(
                row.notes,
                noteLine(g.session, parsed.data.note),
              ),
            },
          });
        }
        return { updated: rows.length };
      },
    );
    revalidatePath("/continuous-auditing/exceptions");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "ca_note", tenantId },
      "Exception note failed",
    );
    return { success: false, error: "Could not add the note." };
  }
}
