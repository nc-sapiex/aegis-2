"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { logger } from "@/lib/logger";
import standardTemplates from "@/data/seed/concurrent-audit-templates.json";
import { SaveTemplateSchema, type SaveTemplateInput } from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

async function guard() {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "concurrent_audit:manage")) {
    return { session, error: "Forbidden" } as const;
  }
  if (
    !(await isFeatureEnabled(
      session.user.tenantId,
      MODULE_FLAGS.concurrentAudit,
    ))
  ) {
    return {
      session,
      error: "Concurrent audit is not enabled for this bank",
    } as const;
  }
  return { session, error: null } as const;
}

/** Create or edit a scope template (admin edit of the RBI-aligned seed). */
export async function saveConcurrentTemplate(
  input: SaveTemplateInput,
): Promise<Result<{ id: string }>> {
  const { session, error } = await guard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  const parsed = SaveTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      v.templateId
        ? "concurrent_audit.template_updated"
        : "concurrent_audit.template_created",
      async (tx) => {
        const data = {
          scopeArea: v.scopeArea,
          name: v.name,
          description: v.description || null,
          isActive: v.isActive,
          checklistItems: v.checkpoints,
        };
        if (v.templateId) {
          const existing = await tx.concurrentAuditTemplate.findFirst({
            where: { id: v.templateId, tenantId },
            select: { id: true },
          });
          if (!existing) throw new Error("Template not found");
          return tx.concurrentAuditTemplate.update({
            where: { id: v.templateId },
            data,
            select: { id: true },
          });
        }
        return tx.concurrentAuditTemplate.create({
          data: { tenantId, ...data },
          select: { id: true },
        });
      },
    );
    revalidatePath("/concurrent-audit/templates");
    return { success: true, data: saved };
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "P2002") {
      return {
        success: false,
        error: "A template with this name already exists in this area",
      };
    }
    if (err instanceof Error && err.message === "Template not found") {
      return { success: false, error: err.message };
    }
    logger.error({ err }, "Failed to save concurrent audit template");
    return { success: false, error: "Failed to save the template" };
  }
}

/**
 * Load the RBI-aligned standard templates for a tenant that has none of
 * them yet. Existing templates (same area and name) are left untouched.
 */
export async function loadStandardConcurrentTemplates(): Promise<
  Result<{ created: number }>
> {
  const { session, error } = await guard();
  if (error) return { success: false, error };
  const tenantId = session.user.tenantId;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "concurrent_audit.templates_loaded",
      (tx) =>
        tx.concurrentAuditTemplate.createMany({
          data: standardTemplates.map((t) => ({
            tenantId,
            scopeArea: t.scopeArea,
            name: t.name,
            description: t.description,
            checklistItems: t.checklistItems,
          })),
          skipDuplicates: true,
        }),
    );
    revalidatePath("/concurrent-audit/templates");
    return { success: true, data: { created: result.count } };
  } catch (err) {
    logger.error({ err }, "Failed to load standard concurrent templates");
    return { success: false, error: "Failed to load the standard templates" };
  }
}
