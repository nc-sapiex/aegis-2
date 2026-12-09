"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { updateRequisitionTemplate } from "@/data-access/requisitions";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { TemplateSchema, type ActionResult } from "./schemas";

/**
 * Replace the bank's requisition template (`tenant.settings.requisitionTemplate`).
 * New requisitions start from it; requisitions already started keep their
 * own items.
 */
export async function saveRequisitionTemplate(input: {
  items: { title: string; description?: string }[];
}): Promise<ActionResult<{ itemCount: number }>> {
  const session = await getRequiredSession();

  if (!hasPermission(session.user.roles, "admin:manage_settings")) {
    return {
      success: false,
      error: "You do not have permission to update settings.",
    };
  }

  const parsed = TemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    await updateRequisitionTemplate(
      session,
      parsed.data.items.map((item) => ({
        title: item.title,
        description: item.description ?? "",
      })),
    );
    revalidatePath("/settings");
    return { success: true, data: { itemCount: parsed.data.items.length } };
  } catch (error) {
    logger.error(
      {
        error,
        action: "save_requisition_template",
        tenantId: session.user.tenantId,
      },
      "Failed to save requisition template",
    );
    return {
      success: false,
      error: "Failed to save the template. Please try again.",
    };
  }
}
