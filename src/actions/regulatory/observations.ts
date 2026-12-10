"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/permissions";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isAtrEditable } from "@/lib/atr-state-machine";
import { parseBulkParas } from "@/lib/regulatory-bulk-paras";
import { logger } from "@/lib/logger";
import {
  BulkCreateParasSchema,
  CreateRegulatoryObservationSchema,
  SaveAtrDraftSchema,
  UpdateParaDetailsSchema,
  type BulkCreateParasInput,
  type CreateRegulatoryObservationInput,
  type SaveAtrDraftInput,
  type UpdateParaDetailsInput,
} from "./schemas";
import {
  errorMessage,
  regulatoryModuleGate,
  FORBIDDEN,
  type ActionResult,
} from "./shared";

/**
 * Record one observation from an assurance source (RBI inspection,
 * statutory, concurrent or internal audit).
 */
export async function createRegulatoryObservation(
  input: CreateRegulatoryObservationInput,
): Promise<ActionResult<{ id: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = CreateRegulatoryObservationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const row = await withAuditedMutation(
      userActor(session),
      "regulatory_observation.created",
      (tx) =>
        tx.regulatoryObservation.create({
          data: {
            tenantId,
            source: v.source,
            referenceNo: v.referenceNo,
            paraNo: v.paraNo || null,
            description: v.description,
            severity: v.severity,
            riskCategory: v.riskCategory,
            dateReceived: v.dateReceived,
            responseDueDate: v.responseDueDate,
            createdById: session.user.id,
          },
          select: { id: true },
        }),
    );
    revalidatePath("/regulatory");
    return { success: true, data: row };
  } catch (error) {
    logger.error({ error, tenantId }, "createRegulatoryObservation failed");
    return {
      success: false,
      error: errorMessage(error, "Could not record the observation."),
    };
  }
}

/**
 * Bulk entry of an inspection report's paras. All-or-nothing: any parse
 * error, or a para number already recorded under this reference, rejects
 * the whole paste with line numbers.
 */
export async function bulkCreateRegulatoryParas(
  input: BulkCreateParasInput,
): Promise<ActionResult<{ created: number }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = BulkCreateParasSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const header = parsed.data;

  const { rows, errors } = parseBulkParas(header.text);
  if (errors.length > 0) {
    const shown = errors
      .slice(0, 5)
      .map((e) => `Line ${e.line}: ${e.message}`)
      .join(" ");
    const more = errors.length > 5 ? ` (${errors.length - 5} more)` : "";
    return { success: false, error: `${shown}${more}` };
  }
  if (rows.length === 0) {
    return { success: false, error: "No paras found in the pasted text." };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "regulatory_observation.bulk_created",
      async (tx) => {
        const existing = await tx.regulatoryObservation.findMany({
          where: {
            tenantId,
            source: header.source,
            referenceNo: header.referenceNo,
            paraNo: { in: rows.map((r) => r.paraNo) },
          },
          select: { paraNo: true },
        });
        if (existing.length > 0) {
          throw new Error(
            `Already recorded under ${header.referenceNo}: para ${existing
              .map((e) => e.paraNo)
              .join(", ")}.`,
          );
        }
        return tx.regulatoryObservation.createMany({
          data: rows.map((r) => ({
            tenantId,
            source: header.source,
            referenceNo: header.referenceNo,
            paraNo: r.paraNo,
            description: r.description,
            severity: r.severity,
            riskCategory: r.riskCategory,
            dateReceived: header.dateReceived,
            responseDueDate: header.responseDueDate,
            createdById: session.user.id,
          })),
        });
      },
    );
    revalidatePath("/regulatory");
    return { success: true, data: { created: result.count } };
  } catch (error) {
    logger.error({ error, tenantId }, "bulkCreateRegulatoryParas failed");
    return {
      success: false,
      error: errorMessage(error, "Could not record the paras."),
    };
  }
}

/** Correct a para's details (severity, category, text, due date). */
export async function updateRegulatoryParaDetails(
  input: UpdateParaDetailsInput,
): Promise<ActionResult<{ id: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = UpdateParaDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "regulatory_observation.updated",
      async (tx) => {
        const { count } = await tx.regulatoryObservation.updateMany({
          where: { id: v.id, tenantId, atrStatus: { not: "ACCEPTED" } },
          data: {
            ...(v.description !== undefined
              ? { description: v.description }
              : {}),
            ...(v.severity !== undefined ? { severity: v.severity } : {}),
            ...(v.riskCategory !== undefined
              ? { riskCategory: v.riskCategory || null }
              : {}),
            ...(v.responseDueDate !== undefined
              ? { responseDueDate: v.responseDueDate }
              : {}),
          },
        });
        if (count !== 1) {
          throw new Error("Para not found, or already closed.");
        }
      },
    );
    revalidatePath("/regulatory");
    revalidatePath(`/regulatory/${v.id}`);
    return { success: true, data: { id: v.id } };
  } catch (error) {
    logger.error({ error, tenantId }, "updateRegulatoryParaDetails failed");
    return {
      success: false,
      error: errorMessage(error, "Could not update the para."),
    };
  }
}

/** Save the ATR text while the bank holds the pen (draft or reopened). */
export async function saveAtrDraft(
  input: SaveAtrDraftInput,
): Promise<ActionResult<{ id: string }>> {
  const gate = await regulatoryModuleGate();
  if (!gate.ok) return { success: false, error: gate.error };
  const { session } = gate;
  if (!hasPermission(session.user.roles, "regulatory:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const tenantId = session.user.tenantId;

  const parsed = SaveAtrDraftSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "regulatory_atr.draft_saved",
      async (tx) => {
        const row = await tx.regulatoryObservation.findFirst({
          where: { id: v.id, tenantId },
          select: { atrStatus: true },
        });
        if (!row) throw new Error("Para not found.");
        if (!isAtrEditable(row.atrStatus)) {
          throw new Error(
            "The ATR can be edited only in draft or after it is reopened.",
          );
        }
        const { count } = await tx.regulatoryObservation.updateMany({
          where: { id: v.id, tenantId, atrStatus: row.atrStatus },
          data: { atrText: v.atrText },
        });
        if (count !== 1) {
          throw new Error("The ATR changed meanwhile. Refresh and try again.");
        }
      },
    );
    revalidatePath(`/regulatory/${v.id}`);
    return { success: true, data: { id: v.id } };
  } catch (error) {
    logger.error({ error, tenantId }, "saveAtrDraft failed");
    return {
      success: false,
      error: errorMessage(error, "Could not save the ATR."),
    };
  }
}
