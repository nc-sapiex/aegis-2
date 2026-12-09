"use server";

import { revalidatePath } from "next/cache";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { evaluateDrill } from "@/lib/is-risk-engine";
import { hasPermission } from "@/lib/permissions";
import { guardIsAudit } from "./guard";
import {
  PlanDrillSchema,
  RecordDrillSchema,
  firstIssue,
  type PlanDrillInput,
  type RecordDrillInput,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

export async function planDrDrill(
  input: PlanDrillInput,
): Promise<Result<{ id: string }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = PlanDrillSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const app = await prismaForTenant(tenantId).applicationInventory.findFirst({
    where: { id: parsed.data.applicationId, tenantId },
    select: { id: true },
  });
  if (!app) return { success: false, error: "Application not found." };

  try {
    const drill = await withAuditedMutation(
      userActor(session),
      "is_audit.dr_drill_planned",
      (tx) =>
        tx.isDrDrill.create({
          data: {
            tenantId,
            ...parsed.data,
            status: "PLANNED",
            createdById: session.user.id,
          },
          select: { id: true },
        }),
    );
    revalidatePath("/is-audit/dr-drills");
    return { success: true, data: drill };
  } catch {
    return { success: false, error: "Could not plan the drill." };
  }
}

/**
 * Record what a drill achieved. The outcome comes from the engine; the
 * application's last DR test date moves forward (never back).
 */
export async function recordDrDrillResult(
  input: RecordDrillInput,
): Promise<Result<{ outcome: string }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = RecordDrillSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const {
    drillId,
    conductedDate,
    rtoAchievedMinutes,
    rpoAchievedMinutes,
    issues,
  } = parsed.data;
  if (conductedDate.getTime() > Date.now()) {
    return { success: false, error: "The conducted date is in the future." };
  }

  const db = prismaForTenant(tenantId);
  const drill = await db.isDrDrill.findFirst({
    where: { id: drillId, tenantId },
    select: {
      status: true,
      applicationId: true,
      rtoTargetMinutes: true,
      rpoTargetMinutes: true,
    },
  });
  if (!drill) return { success: false, error: "Drill not found." };
  if (drill.status === "CANCELLED") {
    return { success: false, error: "This drill was cancelled." };
  }

  const { outcome } = evaluateDrill({
    rtoTargetMinutes: drill.rtoTargetMinutes,
    rpoTargetMinutes: drill.rpoTargetMinutes,
    rtoAchievedMinutes,
    rpoAchievedMinutes,
  });
  if (!outcome) return { success: false, error: "Record both RTO and RPO." };

  try {
    await withAuditedMutation(
      userActor(session),
      "is_audit.dr_drill_conducted",
      async (tx) => {
        await tx.isDrDrill.updateMany({
          where: { id: drillId, tenantId },
          data: {
            status: "CONDUCTED",
            conductedDate,
            rtoAchievedMinutes,
            rpoAchievedMinutes,
            outcome,
            issues,
          },
        });
        await tx.applicationInventory.updateMany({
          where: {
            id: drill.applicationId,
            tenantId,
            OR: [
              { lastDrTestDate: null },
              { lastDrTestDate: { lt: conductedDate } },
            ],
          },
          data: { lastDrTestDate: conductedDate, drTested: true },
        });
      },
    );
    revalidatePath("/is-audit/dr-drills");
    revalidatePath("/is-audit");
    return { success: true, data: { outcome } };
  } catch {
    return { success: false, error: "Could not record the drill." };
  }
}

export async function cancelDrDrill(drillId: string): Promise<Result<null>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  try {
    const { count } = await withAuditedMutation(
      userActor(session),
      "is_audit.dr_drill_cancelled",
      (tx) =>
        tx.isDrDrill.updateMany({
          where: { id: drillId, tenantId, status: "PLANNED" },
          data: { status: "CANCELLED" },
        }),
    );
    if (count === 0) {
      return {
        success: false,
        error: "Only a planned drill can be cancelled.",
      };
    }
    revalidatePath("/is-audit/dr-drills");
    return { success: true, data: null };
  } catch {
    return { success: false, error: "Could not cancel the drill." };
  }
}
