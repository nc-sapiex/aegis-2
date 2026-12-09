"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { IS_ENGAGEMENT_TYPE } from "@/data-access/is-audit";
import {
  applyResponse,
  computeRating,
  instantiateItems,
  linkObservation,
  parseItems,
  suggestedSeverity,
  type ChecklistItem,
} from "@/lib/is-checklist-engine";
import { getChecklistTemplate } from "@/lib/is-checklist-templates";
import { hasPermission } from "@/lib/permissions";
import { guardIsAudit } from "./guard";
import {
  ChecklistResponseSchema,
  RaiseObservationSchema,
  StartChecklistSchema,
  firstIssue,
  type ChecklistResponseInput,
  type RaiseObservationInput,
  type StartChecklistInput,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

const STALE =
  "Someone else changed this checklist. Reload the page and try again.";

/** AuditModule that IS observations hang off. Kept inactive so RBIA engagements never pick it up. */
const IS_MODULE_CODE = "IS_EDP";

class StaleChecklistError extends Error {}

function toJson(items: ChecklistItem[]): Prisma.InputJsonValue {
  return items as unknown as Prisma.InputJsonValue;
}

/** Start a seeded checklist on an IS / EDP engagement. */
export async function startChecklist(
  input: StartChecklistInput,
): Promise<Result<{ id: string }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = StartChecklistSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const { engagementId, templateCode, applicationId } = parsed.data;
  const template = getChecklistTemplate(templateCode);
  if (!template) return { success: false, error: "Unknown checklist." };

  const db = prismaForTenant(tenantId);
  const engagement = await db.auditEngagement.findFirst({
    where: { id: engagementId, tenantId, auditType: IS_ENGAGEMENT_TYPE },
    select: { id: true },
  });
  if (!engagement) {
    return { success: false, error: "IS audit engagement not found." };
  }
  let applicationName: string | null = null;
  if (applicationId) {
    const app = await db.applicationInventory.findFirst({
      where: { id: applicationId, tenantId },
      select: { appName: true },
    });
    if (!app) return { success: false, error: "Application not found." };
    applicationName = app.appName;
  }
  const duplicate = await db.isAuditChecklist.findFirst({
    where: { tenantId, engagementId, templateCode, applicationId },
    select: { id: true },
  });
  if (duplicate) {
    return {
      success: false,
      error: "This checklist is already started for this engagement.",
    };
  }

  try {
    const created = await withAuditedMutation(
      userActor(session),
      "is_audit.checklist_started",
      (tx) =>
        tx.isAuditChecklist.create({
          data: {
            tenantId,
            engagementId,
            applicationId,
            category: template.category,
            checklistName: applicationName
              ? `${template.name} — ${applicationName}`
              : template.name,
            templateCode: template.code,
            templateVersion: template.version,
            items: toJson(instantiateItems(template)),
          },
          select: { id: true },
        }),
    );
    revalidatePath("/is-audit/checklists");
    return { success: true, data: created };
  } catch {
    return { success: false, error: "Could not start the checklist." };
  }
}

/** Answer one checklist item with its evidence and remarks. */
export async function saveChecklistResponse(
  input: ChecklistResponseInput,
): Promise<Result<null>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = ChecklistResponseSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const { checklistId, code, ...answer } = parsed.data;

  const checklist = await prismaForTenant(tenantId).isAuditChecklist.findFirst({
    where: { id: checklistId, tenantId },
    select: { items: true, completedAt: true, updatedAt: true },
  });
  if (!checklist) return { success: false, error: "Checklist not found." };
  if (checklist.completedAt) {
    return { success: false, error: "This checklist is completed." };
  }

  const applied = applyResponse(parseItems(checklist.items), code, answer);
  if (!applied.ok) return { success: false, error: applied.error };

  try {
    const { count } = await withAuditedMutation(
      userActor(session),
      "is_audit.checklist_item_answered",
      (tx) =>
        tx.isAuditChecklist.updateMany({
          where: {
            id: checklistId,
            tenantId,
            completedAt: null,
            updatedAt: checklist.updatedAt,
          },
          data: { items: toJson(applied.items) },
        }),
    );
    if (count === 0) return { success: false, error: STALE };
    revalidatePath(`/is-audit/checklists/${checklistId}`);
    return { success: true, data: null };
  } catch {
    return { success: false, error: "Could not save the answer." };
  }
}

/**
 * Complete a fully answered checklist: fix its overall rating and stamp the
 * application's last IS audit date.
 */
export async function completeChecklist(
  checklistId: string,
): Promise<Result<{ overallRating: string }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const checklist = await prismaForTenant(tenantId).isAuditChecklist.findFirst({
    where: { id: checklistId, tenantId },
    select: {
      items: true,
      completedAt: true,
      updatedAt: true,
      applicationId: true,
    },
  });
  if (!checklist) return { success: false, error: "Checklist not found." };
  if (checklist.completedAt) {
    return { success: false, error: "This checklist is already completed." };
  }
  const rating = computeRating(parseItems(checklist.items));
  if (!rating) {
    return { success: false, error: "Answer every item before completing." };
  }

  const now = new Date();
  try {
    const { count } = await withAuditedMutation(
      userActor(session),
      "is_audit.checklist_completed",
      async (tx) => {
        const updated = await tx.isAuditChecklist.updateMany({
          where: {
            id: checklistId,
            tenantId,
            completedAt: null,
            updatedAt: checklist.updatedAt,
          },
          data: {
            overallRating: rating,
            completedAt: now,
            completedById: session.user.id,
          },
        });
        if (updated.count > 0 && checklist.applicationId) {
          await tx.applicationInventory.updateMany({
            where: { id: checklist.applicationId, tenantId },
            data: { lastIsAuditDate: now },
          });
        }
        return updated;
      },
    );
    if (count === 0) return { success: false, error: STALE };
    revalidatePath(`/is-audit/checklists/${checklistId}`);
    revalidatePath("/is-audit/checklists");
    return { success: true, data: { overallRating: rating } };
  } catch {
    return { success: false, error: "Could not complete the checklist." };
  }
}

/**
 * Raise a non-compliant or partial item as a draft Observation on the
 * engagement, and link the item to it.
 */
export async function raiseObservationFromItem(
  input: RaiseObservationInput,
): Promise<Result<{ observationId: string }>> {
  const guard = await guardIsAudit(
    (roles) =>
      hasPermission(roles, "is_audit:manage") &&
      hasPermission(roles, "observation:create"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = RaiseObservationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const { checklistId, code } = parsed.data;

  const checklist = await prismaForTenant(tenantId).isAuditChecklist.findFirst({
    where: { id: checklistId, tenantId },
    select: {
      items: true,
      updatedAt: true,
      checklistName: true,
      engagement: { select: { id: true, branchId: true } },
    },
  });
  if (!checklist) return { success: false, error: "Checklist not found." };

  const items = parseItems(checklist.items);
  const item = items.find((i) => i.code === code);
  if (!item) return { success: false, error: "Checklist item not found." };
  // Validate before writing: the link step re-checks inside the transaction.
  const precheck = linkObservation(items, code, "pending");
  if (!precheck.ok) return { success: false, error: precheck.error };

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "is_audit.observation_raised",
      async (tx) => {
        const auditModule =
          (await tx.auditModule.findFirst({
            where: { tenantId, code: IS_MODULE_CODE },
            select: { id: true },
          })) ??
          (await tx.auditModule.create({
            data: {
              tenantId,
              code: IS_MODULE_CODE,
              name: "IS / EDP audit",
              domain: "IT",
              kinds: ["CHECKLIST"],
              isActive: false,
            },
            select: { id: true },
          }));

        const observation = await tx.observation.create({
          data: {
            tenantId,
            title: `${item.code}: ${item.question}`.slice(0, 200),
            description:
              `${item.remarks ?? ""}\n\nChecklist: ${checklist.checklistName}\nControl: ${item.question}\nEvidence reviewed: ${item.evidence ?? "None recorded"}`.trim(),
            recommendation: `Remediate the control gap so that: ${item.question}`,
            severity: suggestedSeverity(item),
            pertainsTo: "IT",
            riskCategory: "IS_AUDIT",
            moduleId: auditModule.id,
            engagementId: checklist.engagement?.id ?? null,
            branchId: checklist.engagement?.branchId ?? null,
            status: "DRAFT",
            version: 1,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        await tx.observationTimeline.create({
          data: {
            observationId: observation.id,
            tenantId,
            event: "created",
            newValue: "DRAFT",
            comment: `Raised from IS checklist item ${item.code}`,
            createdById: session.user.id,
          },
        });

        const linked = linkObservation(items, code, observation.id);
        if (!linked.ok) throw new Error(linked.error);
        const { count } = await tx.isAuditChecklist.updateMany({
          where: { id: checklistId, tenantId, updatedAt: checklist.updatedAt },
          data: { items: toJson(linked.items) },
        });
        // Roll back the observation if the checklist moved underneath us.
        if (count === 0) throw new StaleChecklistError();
        return { observationId: observation.id };
      },
    );
    revalidatePath(`/is-audit/checklists/${checklistId}`);
    revalidatePath("/findings");
    return { success: true, data: result };
  } catch (error) {
    if (error instanceof StaleChecklistError) {
      return { success: false, error: STALE };
    }
    return { success: false, error: "Could not raise the observation." };
  }
}
