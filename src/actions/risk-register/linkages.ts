"use server";

import { revalidatePath } from "next/cache";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  ActionRefusal,
  FORBIDDEN,
  moduleDisabledError,
  type ActionResult,
} from "./authorize";
import {
  LinkRiskSchema,
  UnlinkRiskSchema,
  type LinkRiskInput,
} from "./schemas";

/**
 * Link a risk to an audit engagement for thematic coverage tracking (SDD
 * p.43, "Audit Engagement → Risk Linkage"). Linking a COMPLETED engagement
 * moves the risk's last-audited date forward to the engagement's end date.
 */
export async function linkRiskToEngagement(
  input: LinkRiskInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = LinkRiskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const linkage = await withAuditedMutation(
      userActor(session),
      "risk_linkage.created",
      async (tx) => {
        const risk = await tx.riskRegister.findFirst({
          where: { id: v.riskId, tenantId },
          select: { id: true, entityId: true, lastAuditedAt: true },
        });
        if (!risk) throw new ActionRefusal("Risk not found");

        const engagement = await tx.auditEngagement.findFirst({
          where: { id: v.engagementId, tenantId },
          select: {
            id: true,
            status: true,
            actualEndDate: true,
            completionDate: true,
          },
        });
        if (!engagement) throw new ActionRefusal("Engagement not found");

        const duplicate = await tx.riskAuditLinkage.findFirst({
          where: {
            tenantId,
            riskRegisterId: risk.id,
            engagementId: engagement.id,
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new ActionRefusal(
            "This risk is already linked to that engagement",
          );
        }

        const created = await tx.riskAuditLinkage.create({
          data: {
            tenantId,
            entityId: risk.entityId,
            riskRegisterId: risk.id,
            engagementId: engagement.id,
            thematicArea: v.thematicArea,
            linkageType: v.linkageType,
          },
          select: { id: true },
        });

        const auditedAt =
          engagement.status === "COMPLETED"
            ? (engagement.actualEndDate ?? engagement.completionDate)
            : null;
        if (
          auditedAt &&
          (!risk.lastAuditedAt || auditedAt > risk.lastAuditedAt)
        ) {
          await tx.riskRegister.update({
            where: { id: risk.id },
            data: { lastAuditedAt: auditedAt },
          });
        }
        return created;
      },
    );
    revalidatePath(`/risk-register/${v.riskId}`);
    return { success: true, data: { id: linkage.id } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error }, "Failed to link risk to engagement");
    return { success: false, error: "Failed to link the engagement." };
  }
}

export async function unlinkRiskFromEngagement(input: {
  linkageId: string;
}): Promise<ActionResult<null>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = UnlinkRiskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const removed = await withAuditedMutation(
      userActor(session),
      "risk_linkage.removed",
      (tx) =>
        tx.riskAuditLinkage.deleteMany({
          where: { id: parsed.data.linkageId, tenantId },
        }),
    );
    if (removed.count === 0) {
      return { success: false, error: "Linkage not found" };
    }
    revalidatePath("/risk-register", "layout");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ error }, "Failed to unlink risk");
    return { success: false, error: "Failed to remove the link." };
  }
}
