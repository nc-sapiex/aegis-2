"use server";

import { revalidatePath } from "next/cache";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import {
  atrStatusLabel,
  evaluateAtrTransition,
  type AtrAction,
} from "@/lib/atr-state-machine";
import { getPermissions, hasPermission } from "@/lib/permissions";
import { authorityLabel } from "@/lib/regulatory-hub";
import { logger } from "@/lib/logger";
import { TransitionAtrSchema, type TransitionAtrInput } from "./schemas";
import {
  activeUserIdsWithRoles,
  errorMessage,
  regulatoryModuleGate,
  FORBIDDEN,
  paraTitle,
  rolesWithPermission,
  type ActionResult,
} from "./shared";

const AUDIT_ACTION: Record<AtrAction, `regulatory_atr.${string}`> = {
  submit_for_review: "regulatory_atr.submitted_for_review",
  return_to_draft: "regulatory_atr.returned_to_draft",
  approve: "regulatory_atr.approved",
  submit_to_authority: "regulatory_atr.submitted_to_authority",
  reopen: "regulatory_atr.reopened",
  accept: "regulatory_atr.accepted",
};

/**
 * Move an ATR one step through src/lib/atr-state-machine.ts. The state
 * machine decides; this action loads the stored record, applies the step
 * with a status predicate (so two concurrent callers cannot both win),
 * appends a RegulatoryAtrEvent and notifies the next people in line.
 */
export async function transitionAtr(
  input: TransitionAtrInput,
): Promise<ActionResult<{ id: string; atrStatus: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:read")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;
  const actorId = session.user.id;

  const parsed = TransitionAtrSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const permissions = getPermissions(session.user.roles);

  try {
    const to = await withAuditedMutation(
      userActor(session),
      AUDIT_ACTION[v.action],
      async (tx) => {
        const row = await tx.regulatoryObservation.findFirst({
          where: { id: v.id, tenantId },
          select: {
            id: true,
            source: true,
            referenceNo: true,
            paraNo: true,
            atrStatus: true,
            atrText: true,
            atrPreparedById: true,
            createdById: true,
            reopenCount: true,
            paraActions: {
              where: { tenantId, ownerUserId: { not: null } },
              select: { ownerUserId: true },
            },
          },
        });
        if (!row) throw new Error("Para not found.");

        const decision = evaluateAtrTransition({
          record: row,
          action: v.action,
          actorId,
          permissions,
          input: {
            comment: v.comment,
            submissionDate: v.submissionDate ?? null,
            submissionReference: v.submissionReference,
          },
        });
        if (!decision.allowed) throw new Error(decision.reason);

        const now = new Date();
        const data: Record<string, unknown> = { atrStatus: decision.to };
        switch (v.action) {
          case "submit_for_review":
            data.atrPreparedById = actorId;
            data.atrReviewRequestedAt = now;
            break;
          case "return_to_draft":
            data.atrApprovedById = null;
            data.atrApprovedAt = null;
            break;
          case "approve":
            data.atrApprovedById = actorId;
            data.atrApprovedAt = now;
            break;
          case "submit_to_authority":
            data.submittedAt = v.submissionDate;
            data.submissionReference = v.submissionReference;
            data.submittedById = actorId;
            break;
          case "reopen":
            data.rbiComments = v.comment;
            data.reopenCount = row.reopenCount + 1;
            data.escalationLevel = 0;
            data.atrApprovedById = null;
            data.atrApprovedAt = null;
            break;
          case "accept":
            data.acceptedAt = now;
            break;
        }

        const { count } = await tx.regulatoryObservation.updateMany({
          where: { id: row.id, tenantId, atrStatus: row.atrStatus },
          data,
        });
        if (count !== 1) {
          throw new Error("The ATR changed meanwhile. Refresh and try again.");
        }

        await tx.regulatoryAtrEvent.create({
          data: {
            tenantId,
            regulatoryObservationId: row.id,
            action: v.action,
            fromStatus: row.atrStatus,
            toStatus: decision.to,
            comment:
              v.action === "submit_to_authority"
                ? `Ref ${v.submissionReference}`
                : v.comment || null,
            actorId,
          },
        });

        // Who hears about it.
        const title = paraTitle(row);
        const owners = row.paraActions
          .map((a) => a.ownerUserId)
          .filter((id): id is string => Boolean(id));
        let recipients: string[] = [];
        let message = "";
        if (v.action === "submit_for_review") {
          recipients = await activeUserIdsWithRoles(
            tx,
            tenantId,
            rolesWithPermission("regulatory:atr_approve"),
          );
          message = `ATR for ${title} is waiting for CAE review`;
        } else if (v.action === "approve") {
          recipients = [
            ...(row.atrPreparedById ? [row.atrPreparedById] : []),
            ...(await activeUserIdsWithRoles(
              tx,
              tenantId,
              rolesWithPermission("regulatory:atr_submit"),
            )),
          ];
          message = `ATR for ${title} approved by CAE; ready to submit to ${authorityLabel(row.source)}`;
        } else if (v.action === "return_to_draft") {
          recipients = row.atrPreparedById ? [row.atrPreparedById] : [];
          message = `ATR for ${title} returned to draft`;
        } else if (v.action === "reopen") {
          recipients = [
            ...owners,
            ...(row.atrPreparedById ? [row.atrPreparedById] : []),
            ...(await activeUserIdsWithRoles(
              tx,
              tenantId,
              rolesWithPermission("regulatory:atr_approve"),
            )),
          ];
          message = `${title} reopened on comments from ${authorityLabel(row.source)}`;
        } else {
          recipients = [
            ...owners,
            ...(row.atrPreparedById ? [row.atrPreparedById] : []),
          ];
          message = `ATR for ${title}: ${atrStatusLabel(decision.to).toLowerCase()}`;
        }

        const unique = [...new Set(recipients)].filter((id) => id !== actorId);
        await createInAppNotifications(
          tx,
          unique.map((recipientId) => ({
            tenantId,
            recipientId,
            type: `regulatory.atr_${v.action}`,
            title: message,
            body: v.comment || null,
            href: `/regulatory/${row.id}`,
          })),
        );

        return decision.to;
      },
    );

    revalidatePath("/regulatory");
    revalidatePath(`/regulatory/${v.id}`);
    return { success: true, data: { id: v.id, atrStatus: to } };
  } catch (error) {
    logger.error({ error, tenantId, action: v.action }, "transitionAtr failed");
    return {
      success: false,
      error: errorMessage(error, "Could not move the ATR."),
    };
  }
}
