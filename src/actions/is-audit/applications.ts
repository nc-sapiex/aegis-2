"use server";

import { revalidatePath } from "next/cache";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { guardIsAudit, isUniqueViolation } from "./guard";
import {
  ApplicationSchema,
  firstIssue,
  type ApplicationInput,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

/** Add an application to the IS inventory, or update one (SDD p.63). */
export async function saveApplication(
  input: ApplicationInput,
): Promise<Result<{ id: string }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = ApplicationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const { id, ...fields } = parsed.data;

  if (id) {
    const existing = await prismaForTenant(
      tenantId,
    ).applicationInventory.findFirst({
      where: { id, tenantId },
      select: { id: true },
    });
    if (!existing) return { success: false, error: "Application not found." };
  }

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      id ? "is_audit.application_updated" : "is_audit.application_added",
      async (tx) => {
        if (id) {
          await tx.applicationInventory.updateMany({
            where: { id, tenantId },
            data: fields,
          });
          return { id };
        }
        return tx.applicationInventory.create({
          data: { tenantId, ...fields },
          select: { id: true },
        });
      },
    );
    revalidatePath("/is-audit");
    return { success: true, data: { id: saved.id } };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        success: false,
        error: "An application with this name is already in the inventory.",
      };
    }
    return { success: false, error: "Could not save the application." };
  }
}

/** Retire an application from the inventory without deleting its history. */
export async function setApplicationActive(
  applicationId: string,
  isActive: boolean,
): Promise<Result<null>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  try {
    const { count } = await withAuditedMutation(
      userActor(session),
      isActive
        ? "is_audit.application_reactivated"
        : "is_audit.application_retired",
      (tx) =>
        tx.applicationInventory.updateMany({
          where: { id: applicationId, tenantId },
          data: { isActive },
        }),
    );
    if (count === 0) return { success: false, error: "Application not found." };
    revalidatePath("/is-audit");
    return { success: true, data: null };
  } catch {
    return { success: false, error: "Could not update the application." };
  }
}
