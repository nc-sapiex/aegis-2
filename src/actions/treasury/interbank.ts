"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  NOT_ENABLED,
  errorMessage,
  isoDate,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

const BANK_TYPES = ["COMMERCIAL", "UCB", "STCB_DCCB", "SFB", "OTHER"] as const;
const EXPOSURE_TYPES = ["TERM_DEPOSIT", "CALL_NOTICE", "CD", "OTHER"] as const;

export type CounterpartyInput = {
  id?: string;
  name: string;
  bankType: (typeof BANK_TYPES)[number];
  underRbiDirections: boolean;
  active: boolean;
};

export async function saveCounterparty(
  input: CounterpartyInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot change counterparty banks." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 200) {
    return { success: false, error: "Enter the bank's name." };
  }
  if (!BANK_TYPES.includes(input.bankType)) {
    return { success: false, error: "Choose the bank type." };
  }
  if (input.id) {
    const existing = await prismaForTenant(
      tenantId,
    ).interbankCounterparty.findFirst({
      where: { id: input.id, tenantId },
      select: { id: true },
    });
    if (!existing) return { success: false, error: "Bank not found." };
  }
  const data = {
    name,
    bankType: input.bankType,
    underRbiDirections: input.underRbiDirections,
    active: input.active,
  };

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.counterparty_saved",
      async (tx) => {
        if (input.id) {
          await tx.interbankCounterparty.updateMany({
            where: { id: input.id, tenantId },
            data,
          });
          return input.id;
        }
        const row = await tx.interbankCounterparty.create({
          data: { tenantId, ...data },
          select: { id: true },
        });
        return row.id;
      },
    );
    revalidatePath("/treasury/interbank");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury counterparty failed");
    return { success: false, error: errorMessage(error) };
  }
}

export type ExposureInput = {
  counterpartyId: string;
  asOfDate: string; // yyyy-mm-dd
  exposureType: (typeof EXPOSURE_TYPES)[number];
  amount: number;
  provisionHeld: number;
};

export async function recordExposure(
  input: ExposureInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot record inter-bank exposure." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const asOfDate = isoDate(input.asOfDate);
  if (!asOfDate) return { success: false, error: "Enter the as-of date." };
  if (!EXPOSURE_TYPES.includes(input.exposureType)) {
    return { success: false, error: "Choose the exposure type." };
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { success: false, error: "Amount must be a positive amount." };
  }
  if (!Number.isFinite(input.provisionHeld) || input.provisionHeld < 0) {
    return { success: false, error: "Provision held cannot be negative." };
  }
  const counterparty = await prismaForTenant(
    tenantId,
  ).interbankCounterparty.findFirst({
    where: { id: input.counterpartyId, tenantId },
    select: { id: true },
  });
  if (!counterparty) return { success: false, error: "Choose a bank." };

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.exposure_recorded",
      async (tx) => {
        const row = await tx.interbankExposure.create({
          data: {
            tenantId,
            counterpartyId: counterparty.id,
            asOfDate,
            exposureType: input.exposureType,
            amount: input.amount,
            provisionHeld: input.provisionHeld,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        return row.id;
      },
    );
    revalidatePath("/treasury/interbank");
    revalidatePath("/treasury");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury exposure failed");
    return { success: false, error: errorMessage(error) };
  }
}

export async function deleteExposure(id: string): Promise<ActionResult> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot record inter-bank exposure." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  try {
    const removed = await withAuditedMutation(
      userActor(session),
      "treasury.exposure_deleted",
      async (tx) =>
        (await tx.interbankExposure.deleteMany({ where: { id, tenantId } }))
          .count,
    );
    if (removed === 0) return { success: false, error: "Exposure not found." };
    revalidatePath("/treasury/interbank");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury exposure delete failed");
    return { success: false, error: errorMessage(error) };
  }
}
