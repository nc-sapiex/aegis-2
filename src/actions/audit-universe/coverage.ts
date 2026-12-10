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
  parseDateOnly,
  type ActionResult,
} from "../risk-register/authorize";
import {
  RemoveCoverageSchema,
  SaveCoverageSchema,
  type SaveCoverageInput,
} from "../risk-register/schemas";

/**
 * Create or update an entity's coverage for one audit type: planned
 * periodicity (null = the RBI requirement), surprise character, and the last
 * completed audit.
 */
export async function saveCoverage(
  input: SaveCoverageInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "audit_universe:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = SaveCoverageSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const data = {
    frequencyOverride: v.frequencyOverride,
    surpriseRequired: v.surpriseRequired,
    lastAuditDate: v.lastAuditDate ? parseDateOnly(v.lastAuditDate) : null,
    lastAuditRating: v.lastAuditRating ?? null,
  };

  try {
    const coverage = await withAuditedMutation(
      userActor(session),
      "universe_coverage.saved",
      async (tx) => {
        const entity = await tx.auditUniverseEntity.findFirst({
          where: { id: v.entityId, tenantId },
          select: { id: true },
        });
        if (!entity) throw new ActionRefusal("Entity not found");

        const existing = await tx.auditUniverseCoverage.findFirst({
          where: { tenantId, entityId: entity.id, auditType: v.auditType },
          select: { id: true },
        });
        if (existing) {
          return tx.auditUniverseCoverage.update({
            where: { id: existing.id },
            data,
            select: { id: true },
          });
        }
        return tx.auditUniverseCoverage.create({
          data: {
            tenantId,
            entityId: entity.id,
            auditType: v.auditType,
            ...data,
          },
          select: { id: true },
        });
      },
    );
    revalidatePath("/audit-universe");
    revalidatePath(`/audit-universe/${v.entityId}`);
    return { success: true, data: { id: coverage.id } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error }, "Failed to save coverage");
    return { success: false, error: "Failed to save the coverage." };
  }
}

export async function removeCoverage(input: {
  coverageId: string;
}): Promise<ActionResult<null>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "audit_universe:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = RemoveCoverageSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const removed = await withAuditedMutation(
      userActor(session),
      "universe_coverage.removed",
      (tx) =>
        tx.auditUniverseCoverage.deleteMany({
          where: { id: parsed.data.coverageId, tenantId },
        }),
    );
    if (removed.count === 0) {
      return { success: false, error: "Coverage not found" };
    }
    revalidatePath("/audit-universe", "layout");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ error }, "Failed to remove coverage");
    return { success: false, error: "Failed to remove the coverage." };
  }
}
