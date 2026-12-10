"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { parseDealCsv } from "@/lib/treasury-import";
import {
  NOT_ENABLED,
  errorMessage,
  isoDate,
  readCsvUpload,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

export type ApprovedBrokerInput = {
  id?: string;
  name: string;
  registrationNo?: string;
  approvedOn: string; // yyyy-mm-dd
  validUntil?: string; // yyyy-mm-dd
  active: boolean;
  remark?: string;
};

/** Add a broker to the Board-approved list, or edit one already on it. */
export async function saveApprovedBroker(
  input: ApprovedBrokerInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return {
      success: false,
      error: "You cannot change the approved broker list.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }

  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 200) {
    return { success: false, error: "Enter the broker's name." };
  }
  const approvedOn = isoDate(input.approvedOn);
  if (!approvedOn) return { success: false, error: "Enter the approval date." };
  const validUntil = input.validUntil ? isoDate(input.validUntil) : null;
  if (input.validUntil && !validUntil) {
    return { success: false, error: "The valid-until date is not a date." };
  }
  if (validUntil && validUntil.getTime() < approvedOn.getTime()) {
    return {
      success: false,
      error: "Valid until is before the approval date.",
    };
  }

  // Withdrawing an open-ended approval closes it today, so deals made while
  // the broker was approved stay approved.
  const today = new Date(
    `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`,
  );
  const effectiveUntil =
    !input.active && !validUntil
      ? today.getTime() < approvedOn.getTime()
        ? approvedOn
        : today
      : validUntil;

  const data = {
    name,
    registrationNo: input.registrationNo?.trim() || null,
    approvedOn,
    validUntil: effectiveUntil,
    active: input.active,
    remark: input.remark?.trim() || null,
  };

  if (input.id) {
    const existing = await prismaForTenant(tenantId).approvedBroker.findFirst({
      where: { id: input.id, tenantId },
      select: { id: true },
    });
    if (!existing) return { success: false, error: "Broker not found." };
  }

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.broker_saved",
      async (tx) => {
        if (input.id) {
          await tx.approvedBroker.updateMany({
            where: { id: input.id, tenantId },
            data,
          });
          return input.id;
        }
        const created = await tx.approvedBroker.create({
          data: { tenantId, ...data },
          select: { id: true },
        });
        return created.id;
      },
    );
    revalidatePath("/treasury/brokers");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury broker save failed");
    return { success: false, error: errorMessage(error) };
  }
}

/** Append a CSV of deals (purchases and sales) for broker analysis. */
export async function importDeals(
  formData: FormData,
): Promise<ActionResult<{ imported: number }> & { errors?: string[] }> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot import deals." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const upload = await readCsvUpload(formData, "file");
  if (!upload.ok) return { success: false, error: upload.error };
  const parsed = parseDealCsv(upload.text);
  if (parsed.errors.length > 0) {
    return {
      success: false,
      error: `The file has ${parsed.errors.length} problem(s); nothing was imported.`,
      errors: parsed.errors.slice(0, 50),
    };
  }

  const importBatchId = randomUUID();
  try {
    await withAuditedMutation(
      userActor(session),
      "treasury.deals_imported",
      async (tx) => {
        await tx.treasuryDeal.createMany({
          data: parsed.rows.map((r) => ({
            tenantId,
            importBatchId,
            dealDate: r.dealDate,
            dealRef: r.dealRef,
            isin: r.isin,
            side: r.side,
            amount: r.amount,
            brokerName: r.brokerName,
            counterpartyType: r.counterpartyType,
          })),
        });
      },
    );
    revalidatePath("/treasury/brokers");
    revalidatePath("/treasury");
    return { success: true, data: { imported: parsed.rows.length } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury deal import failed");
    return { success: false, error: errorMessage(error) };
  }
}

const BREACH_AREAS = ["BROKER", "NON_SLR", "HTM", "INTERBANK"] as const;

export type BreachNoteInput = {
  area: (typeof BREACH_AREAS)[number];
  subjectKey: string;
  period: string;
  reason: string;
};

/** Record why a flagged breach happened, for ACB review. */
export async function recordBreachReason(
  input: BreachNoteInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot record a breach reason." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  if (!BREACH_AREAS.includes(input.area)) {
    return { success: false, error: "Unknown breach area." };
  }
  const reason = input.reason.trim();
  if (reason.length < 5) {
    return { success: false, error: "Give the reason in a sentence." };
  }
  if (!input.subjectKey.trim() || !input.period.trim()) {
    return { success: false, error: "The breach is not identified." };
  }

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.breach_reason_recorded",
      async (tx) => {
        const note = await tx.treasuryBreachNote.create({
          data: {
            tenantId,
            area: input.area,
            subjectKey: input.subjectKey.trim().slice(0, 200),
            period: input.period.trim().slice(0, 40),
            reason: reason.slice(0, 4000),
            recordedById: session.user.id,
          },
          select: { id: true },
        });
        return note.id;
      },
    );
    revalidatePath("/treasury/brokers");
    revalidatePath("/treasury/interbank");
    revalidatePath("/treasury");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury breach note failed");
    return { success: false, error: errorMessage(error) };
  }
}
