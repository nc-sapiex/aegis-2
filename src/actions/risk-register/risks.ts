"use server";

import { revalidatePath } from "next/cache";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { scoreRisk } from "@/lib/risk-register-engine";
import {
  ActionRefusal,
  FORBIDDEN,
  moduleDisabledError,
  parseDateOnly,
  type ActionResult,
} from "./authorize";
import {
  CreateRiskSchema,
  UpdateRiskSchema,
  type CreateRiskInput,
  type UpdateRiskInput,
} from "./schemas";

/**
 * Create a risk register entry against an auditable entity. Inherent,
 * control and residual scores are computed here from likelihood, impact and
 * control effectiveness; the client never sends a score.
 */
export async function createRisk(
  input: CreateRiskInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = CreateRiskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const risk = await withAuditedMutation(
      userActor(session),
      "risk.created",
      async (tx) => {
        const entity = await tx.auditUniverseEntity.findFirst({
          where: { id: v.entityId, tenantId },
          select: { id: true },
        });
        if (!entity) throw new ActionRefusal("Auditable entity not found");

        if (v.riskOwnerId) {
          const owner = await tx.user.findFirst({
            where: { id: v.riskOwnerId, tenantId },
            select: { id: true },
          });
          if (!owner) throw new ActionRefusal("Risk owner not found");
        }

        const scores = scoreRisk(v);
        return tx.riskRegister.create({
          data: {
            tenantId,
            entityId: v.entityId,
            riskStatement: v.riskStatement,
            riskCategory: v.riskCategory,
            likelihood: v.likelihood,
            impact: v.impact,
            controlEffectiveness: v.controlEffectiveness,
            inherentScore: scores.inherentScore,
            controlScore: scores.controlScore,
            residualScore: scores.residualScore,
            riskOwnerId: v.riskOwnerId ?? null,
            mitigationPlan: v.mitigationPlan ?? null,
            nextReviewDue: v.nextReviewDue
              ? parseDateOnly(v.nextReviewDue)
              : null,
          },
          select: { id: true },
        });
      },
    );
    revalidatePath("/risk-register");
    return { success: true, data: { id: risk.id } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error }, "Failed to create risk");
    return { success: false, error: "Failed to create the risk." };
  }
}

/**
 * Update a risk. Any change to likelihood, impact or control effectiveness
 * recomputes all three scores from the merged values.
 */
export async function updateRisk(
  input: UpdateRiskInput,
): Promise<ActionResult<{ id: string; residualScore: number }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = UpdateRiskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { riskId, ...v } = parsed.data;

  try {
    const updated = await withAuditedMutation(
      userActor(session),
      "risk.updated",
      async (tx) => {
        const existing = await tx.riskRegister.findFirst({
          where: { id: riskId, tenantId },
          select: {
            id: true,
            likelihood: true,
            impact: true,
            controlEffectiveness: true,
          },
        });
        if (!existing) throw new ActionRefusal("Risk not found");

        if (v.riskOwnerId) {
          const owner = await tx.user.findFirst({
            where: { id: v.riskOwnerId, tenantId },
            select: { id: true },
          });
          if (!owner) throw new ActionRefusal("Risk owner not found");
        }

        const likelihood = v.likelihood ?? existing.likelihood;
        const impact = v.impact ?? existing.impact;
        const controlEffectiveness =
          v.controlEffectiveness ??
          (existing.controlEffectiveness as NonNullable<
            UpdateRiskInput["controlEffectiveness"]
          >);
        const scores = scoreRisk({ likelihood, impact, controlEffectiveness });

        return tx.riskRegister.update({
          where: { id: existing.id },
          data: {
            ...(v.riskStatement !== undefined && {
              riskStatement: v.riskStatement,
            }),
            ...(v.riskCategory !== undefined && {
              riskCategory: v.riskCategory,
            }),
            ...(v.status !== undefined && { status: v.status }),
            ...(v.riskOwnerId !== undefined && { riskOwnerId: v.riskOwnerId }),
            ...(v.mitigationPlan !== undefined && {
              mitigationPlan: v.mitigationPlan,
            }),
            ...(v.nextReviewDue !== undefined && {
              nextReviewDue: v.nextReviewDue
                ? parseDateOnly(v.nextReviewDue)
                : null,
            }),
            likelihood,
            impact,
            controlEffectiveness,
            inherentScore: scores.inherentScore,
            controlScore: scores.controlScore,
            residualScore: scores.residualScore,
          },
          select: { id: true, residualScore: true },
        });
      },
    );
    revalidatePath("/risk-register");
    revalidatePath(`/risk-register/${riskId}`);
    return {
      success: true,
      data: { id: updated.id, residualScore: Number(updated.residualScore) },
    };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error, riskId }, "Failed to update risk");
    return { success: false, error: "Failed to update the risk." };
  }
}
