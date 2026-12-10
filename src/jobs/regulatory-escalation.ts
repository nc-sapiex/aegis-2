import type { Actor } from "@/lib/session-context";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import {
  planEscalation,
  type EscalationAudience,
} from "@/lib/regulatory-ageing-engine";
import { rolesWithPermissionPure } from "@/lib/regulatory-recipients";

/**
 * Regulatory hub escalation (SDD M19) for one tenant.
 *
 * Reads every para whose ATR is still owed, asks the pure engine which have
 * earned a higher escalation level as of `asOf`, notifies that level's
 * audience in-app, and records the level so it is not sent again. One
 * transaction: the level and its notifications commit together.
 *
 * Callers: the session-scoped runRegulatoryEscalation action (after its
 * permission and module-flag checks). A scheduled pg-boss worker is not
 * registered yet; one must check the regulatory_hub flag per tenant first.
 */
export async function processRegulatoryEscalationForTenant(
  tenantId: string,
  asOf: Date,
  actor: Actor,
): Promise<{ escalated: number; notifications: number }> {
  return withAuditedMutation(
    actor,
    "regulatory_observation.escalated",
    async (tx) => {
      const paras = await tx.regulatoryObservation.findMany({
        where: {
          tenantId,
          atrStatus: {
            in: ["DRAFT", "UNDER_REVIEW", "CAE_APPROVED", "REOPENED"],
          },
        },
        select: {
          id: true,
          referenceNo: true,
          paraNo: true,
          atrStatus: true,
          dateReceived: true,
          responseDueDate: true,
          acceptedAt: true,
          escalationLevel: true,
          atrPreparedById: true,
          createdById: true,
          paraActions: {
            where: { tenantId, ownerUserId: { not: null } },
            select: { ownerUserId: true },
          },
        },
      });

      const audienceIds = new Map<EscalationAudience, string[]>();
      async function idsFor(audience: EscalationAudience): Promise<string[]> {
        if (audience === "OWNERS") return [];
        const cached = audienceIds.get(audience);
        if (cached) return cached;
        const roles =
          audience === "CAE"
            ? rolesWithPermissionPure("regulatory:atr_approve")
            : (["ACB_MEMBER"] as const);
        const users = await tx.user.findMany({
          where: { tenantId, status: "ACTIVE", roles: { hasSome: [...roles] } },
          select: { id: true },
        });
        const ids = users.map((u) => u.id);
        audienceIds.set(audience, ids);
        return ids;
      }

      let escalated = 0;
      let notifications = 0;
      for (const para of paras) {
        const plan = planEscalation(para, asOf);
        if (!plan) continue;

        const recipients = new Set<string>();
        for (const audience of plan.notify) {
          if (audience === "OWNERS") {
            for (const a of para.paraActions) {
              if (a.ownerUserId) recipients.add(a.ownerUserId);
            }
            if (para.atrPreparedById) recipients.add(para.atrPreparedById);
            else if (para.createdById) recipients.add(para.createdById);
          } else {
            for (const id of await idsFor(audience)) recipients.add(id);
          }
        }

        const { count } = await tx.regulatoryObservation.updateMany({
          where: {
            id: para.id,
            tenantId,
            escalationLevel: para.escalationLevel,
          },
          data: { escalationLevel: plan.level },
        });
        if (count !== 1) continue;
        escalated++;

        const title = para.paraNo
          ? `${para.referenceNo} para ${para.paraNo}`
          : para.referenceNo;
        const result = await createInAppNotifications(
          tx,
          [...recipients].map((recipientId) => ({
            tenantId,
            recipientId,
            type: `regulatory.escalation_l${plan.level}`,
            title: `Escalation L${plan.level}: ${title}`,
            body: plan.reason,
            href: `/regulatory/${para.id}`,
          })),
        );
        notifications += result.count;
      }

      return { escalated, notifications };
    },
  );
}
