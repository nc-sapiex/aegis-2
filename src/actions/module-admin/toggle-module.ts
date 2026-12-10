"use server";

import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { prismaForTenant } from "@/lib/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { revalidatePath } from "next/cache";
import { checkModuleToggle } from "@/lib/module-replacement";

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
  const db = prismaForTenant(tenantId);
  const modules = await db.auditModule.findMany({
    where: { tenantId },
    select: {
      id: true,
      code: true,
      isActive: true,
      replaces: true,
      packInstall: { select: { packCode: true } },
    },
  });
  const toReplaceable = (m: (typeof modules)[number]) => ({
    code: m.code,
    packCode: m.packInstall?.packCode ?? null,
    isActive: m.isActive,
    replaces: m.replaces,
  });
  const mod = modules.find((m) => m.id === moduleId);
  if (!mod) return { success: false, error: "Module not found." };
  // A core module may be switched off only while every module that replaces
  // it is on; a replacement may not be switched off while the core module it
  // replaces is off (src/lib/module-replacement.ts).
  const verdict = checkModuleToggle(
    toReplaceable(mod),
    isActive,
    modules.map(toReplaceable),
  );
  if (!verdict.ok) return { success: false, error: verdict.error };

  return withAuditedMutation(
    userActor(session),
    "module.toggled",
    async (tx) => {
      await tx.auditModule.update({
        where: { id: moduleId, tenantId },
        data: { isActive },
      });
      revalidatePath("/settings/modules");
      return { success: true };
    },
  );
}
