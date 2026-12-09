"use server";

import { revalidatePath } from "next/cache";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  defaultAuditTypes,
  defaultSurpriseRequired,
} from "@/lib/audit-universe-engine";
import {
  ActionRefusal,
  FORBIDDEN,
  moduleDisabledError,
  type ActionResult,
} from "../risk-register/authorize";
import {
  CreateEntitySchema,
  UpdateEntitySchema,
  type CreateEntityInput,
  type UpdateEntityInput,
} from "../risk-register/schemas";

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Add an auditable entity (SDD M14: branch, HO department, process, product,
 * channel, IT system, vendor, zone, project) with one coverage row per audit
 * type it is subject to. With no audit types given, the entity type's
 * defaults apply.
 */
export async function createUniverseEntity(
  input: CreateEntityInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "audit_universe:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = CreateEntitySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const auditTypes = [
    ...new Set(
      v.auditTypes && v.auditTypes.length > 0
        ? v.auditTypes
        : defaultAuditTypes(v.entityType),
    ),
  ];

  try {
    const entity = await withAuditedMutation(
      userActor(session),
      "universe_entity.created",
      async (tx) => {
        if (v.branchId) {
          const branch = await tx.branch.findFirst({
            where: { id: v.branchId, tenantId },
            select: { id: true },
          });
          if (!branch) throw new ActionRefusal("Branch not found");
        }
        return tx.auditUniverseEntity.create({
          data: {
            tenantId,
            entityType: v.entityType,
            name: v.name,
            description: v.description ?? null,
            branchId: v.branchId ?? null,
            riskScore: v.recordedScore ?? null,
            coverages: {
              create: auditTypes.map((auditType) => ({
                tenantId,
                auditType,
                surpriseRequired: defaultSurpriseRequired(auditType),
              })),
            },
          },
          select: { id: true },
        });
      },
    );
    revalidatePath("/audit-universe");
    return { success: true, data: { id: entity.id } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    if (isUniqueViolation(error)) {
      return {
        success: false,
        error: "An entity of this type with this name already exists.",
      };
    }
    logger.error({ error }, "Failed to create universe entity");
    return { success: false, error: "Failed to add the entity." };
  }
}

export async function updateUniverseEntity(
  input: UpdateEntityInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "audit_universe:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = UpdateEntitySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { entityId, ...v } = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "universe_entity.updated",
      async (tx) => {
        const existing = await tx.auditUniverseEntity.findFirst({
          where: { id: entityId, tenantId },
          select: { id: true },
        });
        if (!existing) throw new ActionRefusal("Entity not found");
        await tx.auditUniverseEntity.update({
          where: { id: existing.id },
          data: {
            ...(v.name !== undefined && { name: v.name }),
            ...(v.description !== undefined && { description: v.description }),
            ...(v.recordedScore !== undefined && {
              riskScore: v.recordedScore,
            }),
            ...(v.status !== undefined && { status: v.status }),
          },
        });
      },
    );
    revalidatePath("/audit-universe");
    revalidatePath(`/audit-universe/${entityId}`);
    return { success: true, data: { id: entityId } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    if (isUniqueViolation(error)) {
      return {
        success: false,
        error: "An entity of this type with this name already exists.",
      };
    }
    logger.error({ error, entityId }, "Failed to update universe entity");
    return { success: false, error: "Failed to update the entity." };
  }
}

/**
 * Add every branch that is not yet in the universe as a BRANCH entity with
 * RBIA and internal-inspection coverage. The RBIA last-audit date and rating
 * come from the branch record. Existing branch entities are left untouched.
 */
export async function syncBranchesToUniverse(): Promise<
  ActionResult<{ created: number; skipped: number }>
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "audit_universe:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "universe_entity.branches_synced",
      async (tx) => {
        const branches = await tx.branch.findMany({
          where: { tenantId },
          select: {
            id: true,
            code: true,
            name: true,
            lastAuditDate: true,
            lastAuditRating: true,
          },
          orderBy: { code: "asc" },
        });
        const existing = await tx.auditUniverseEntity.findMany({
          where: { tenantId, entityType: "BRANCH" },
          select: { branchId: true, name: true },
        });
        const linked = new Set(existing.map((e) => e.branchId));
        const names = new Set(existing.map((e) => e.name));

        let created = 0;
        let skipped = 0;
        for (const b of branches) {
          const name = `${b.code} - ${b.name}`.slice(0, 100);
          if (linked.has(b.id) || names.has(name)) {
            skipped++;
            continue;
          }
          await tx.auditUniverseEntity.create({
            data: {
              tenantId,
              entityType: "BRANCH",
              name,
              branchId: b.id,
              coverages: {
                create: [
                  {
                    tenantId,
                    auditType: "RBIA",
                    surpriseRequired: false,
                    lastAuditDate: b.lastAuditDate,
                    lastAuditRating: b.lastAuditRating,
                  },
                  {
                    tenantId,
                    auditType: "INTERNAL_INSPECTION",
                    surpriseRequired: true,
                  },
                ],
              },
            },
          });
          names.add(name);
          created++;
        }
        return { created, skipped };
      },
    );
    revalidatePath("/audit-universe");
    return { success: true, data: result };
  } catch (error) {
    logger.error({ error }, "Failed to sync branches to the audit universe");
    return { success: false, error: "Failed to add branches." };
  }
}
