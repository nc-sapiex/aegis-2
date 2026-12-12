"use server";

import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { lockTenantModules } from "@/data-access/row-locks";
import { revalidatePath } from "next/cache";
import {
  checkModuleToggle,
  replacementSelect,
  toReplaceable,
} from "@/lib/module-replacement";

export async function toggleModule(
  moduleId: string,
  isActive: boolean,
): Promise<{ success: true } | { success: false; error: string }> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "module:manage")) {
    return {
      success: false,
      error: "You do not have permission to manage modules.",
    };
  }
  const tenantId = session.user.tenantId;

  const result = await withAuditedMutation(
    userActor(session),
    "module.toggled",
    async (
      tx,
    ): Promise<{ success: true } | { success: false; error: string }> => {
      // Lock, then read and check: two admins toggling a core module and its
      // replacement at once must not both pass the check against the same
      // snapshot (src/data-access/row-locks.ts).
      await lockTenantModules(tx, tenantId);
      const modules = await tx.auditModule.findMany({
        where: { tenantId },
        select: replacementSelect,
      });
      const mod = modules.find((m) => m.id === moduleId);
      if (!mod) return { success: false, error: "Module not found." };
      // A core module may be switched off only while every installed module
      // that replaces it is on; a replacement may not be switched off while
      // the core module it replaces is off (src/lib/module-replacement.ts).
      const verdict = checkModuleToggle(
        toReplaceable(mod),
        isActive,
        modules.map(toReplaceable),
      );
      if (!verdict.ok) return { success: false, error: verdict.error };

      await tx.auditModule.update({
        where: { id: moduleId, tenantId },
        data: { isActive },
      });
      return { success: true };
    },
  );
  if (result.success) revalidatePath("/settings/modules");
  return result;
}
