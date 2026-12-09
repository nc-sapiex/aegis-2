"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { getRequiredSession } from "@/data-access/session";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  computeKriStatus,
  isNewBreach,
  validateKriThresholds,
  type KriDirection,
  type KriStatus,
} from "@/lib/risk-register-engine";
import {
  ActionRefusal,
  FORBIDDEN,
  moduleDisabledError,
  type ActionResult,
} from "./authorize";
import {
  CreateKriSchema,
  RecordKriValueSchema,
  UpdateKriThresholdsSchema,
  type CreateKriInput,
  type RecordKriValueInput,
  type UpdateKriThresholdsInput,
} from "./schemas";

type Tx = Prisma.TransactionClient;

/** Bell row for the risk owner when a KRI moves into breach. */
async function notifyBreach(
  tx: Tx,
  args: {
    tenantId: string;
    ownerId: string | null;
    riskId: string;
    kriName: string;
    value: number;
    unit: string | null;
  },
) {
  if (!args.ownerId) return;
  await createInAppNotification(tx, {
    tenantId: args.tenantId,
    recipientId: args.ownerId,
    type: "kri.breached",
    title: `KRI breached: ${args.kriName}`,
    body: `Latest reading ${args.value}${args.unit ? ` ${args.unit}` : ""} crossed the breach threshold.`,
    href: `/risk-register/${args.riskId}`,
  });
}

export async function createKri(
  input: CreateKriInput,
): Promise<ActionResult<{ id: string; breachStatus: KriStatus }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = CreateKriSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const bandError = validateKriThresholds(v);
  if (bandError) return { success: false, error: bandError };

  const currentValue = v.currentValue ?? null;
  const breachStatus = computeKriStatus(currentValue, v);

  try {
    const kri = await withAuditedMutation(
      userActor(session),
      "kri.created",
      async (tx) => {
        const risk = await tx.riskRegister.findFirst({
          where: { id: v.riskId, tenantId },
          select: { id: true, riskOwnerId: true },
        });
        if (!risk) throw new ActionRefusal("Risk not found");

        const created = await tx.keyRiskIndicator.create({
          data: {
            tenantId,
            riskRegisterId: risk.id,
            name: v.name,
            description: v.description ?? null,
            unit: v.unit ?? null,
            direction: v.direction,
            frequency: v.frequency,
            thresholdLow: v.thresholdLow,
            thresholdHigh: v.thresholdHigh,
            currentValue,
            breachStatus,
            lastUpdated: currentValue === null ? null : new Date(),
          },
          select: { id: true },
        });
        if (breachStatus === "BREACH" && currentValue !== null) {
          await notifyBreach(tx, {
            tenantId,
            ownerId: risk.riskOwnerId,
            riskId: risk.id,
            kriName: v.name,
            value: currentValue,
            unit: v.unit ?? null,
          });
        }
        return created;
      },
    );
    revalidatePath(`/risk-register/${v.riskId}`);
    revalidatePath("/risk-register");
    return { success: true, data: { id: kri.id, breachStatus } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error }, "Failed to create KRI");
    return { success: false, error: "Failed to add the KRI." };
  }
}

/**
 * Record the latest KRI reading. The breach status is recomputed; a move into
 * BREACH notifies the risk owner in the same transaction.
 */
export async function recordKriValue(
  input: RecordKriValueInput,
): Promise<ActionResult<{ breachStatus: KriStatus; newBreach: boolean }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = RecordKriValueSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { kriId, value } = parsed.data;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "kri.value_recorded",
      async (tx) => {
        const kri = await tx.keyRiskIndicator.findFirst({
          where: { id: kriId, tenantId },
          include: {
            riskRegister: { select: { id: true, riskOwnerId: true } },
          },
        });
        if (!kri) throw new ActionRefusal("KRI not found");

        const breachStatus = computeKriStatus(value, {
          thresholdLow:
            kri.thresholdLow === null ? null : Number(kri.thresholdLow),
          thresholdHigh:
            kri.thresholdHigh === null ? null : Number(kri.thresholdHigh),
          direction: kri.direction as KriDirection,
        });
        const newBreach = isNewBreach(kri.breachStatus, breachStatus);

        await tx.keyRiskIndicator.update({
          where: { id: kri.id },
          data: { currentValue: value, breachStatus, lastUpdated: new Date() },
        });
        if (newBreach) {
          await notifyBreach(tx, {
            tenantId,
            ownerId: kri.riskRegister.riskOwnerId,
            riskId: kri.riskRegister.id,
            kriName: kri.name,
            value,
            unit: kri.unit,
          });
        }
        return { breachStatus, newBreach, riskId: kri.riskRegister.id };
      },
    );
    revalidatePath(`/risk-register/${result.riskId}`);
    revalidatePath("/risk-register");
    return {
      success: true,
      data: { breachStatus: result.breachStatus, newBreach: result.newBreach },
    };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error, kriId }, "Failed to record KRI value");
    return { success: false, error: "Failed to record the reading." };
  }
}

/** Change a KRI's thresholds or direction; status is recomputed. */
export async function updateKriThresholds(
  input: UpdateKriThresholdsInput,
): Promise<ActionResult<{ breachStatus: KriStatus }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "risk_register:manage")) {
    return { success: false, error: FORBIDDEN };
  }
  const disabled = await moduleDisabledError(session.user.tenantId);
  if (disabled) return { success: false, error: disabled };
  const tenantId = session.user.tenantId;

  const parsed = UpdateKriThresholdsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;
  const bandError = validateKriThresholds(v);
  if (bandError) return { success: false, error: bandError };

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "kri.thresholds_updated",
      async (tx) => {
        const kri = await tx.keyRiskIndicator.findFirst({
          where: { id: v.kriId, tenantId },
          include: {
            riskRegister: { select: { id: true, riskOwnerId: true } },
          },
        });
        if (!kri) throw new ActionRefusal("KRI not found");

        const current =
          kri.currentValue === null ? null : Number(kri.currentValue);
        const breachStatus = computeKriStatus(current, v);
        await tx.keyRiskIndicator.update({
          where: { id: kri.id },
          data: {
            direction: v.direction,
            thresholdLow: v.thresholdLow,
            thresholdHigh: v.thresholdHigh,
            breachStatus,
          },
        });
        if (current !== null && isNewBreach(kri.breachStatus, breachStatus)) {
          await notifyBreach(tx, {
            tenantId,
            ownerId: kri.riskRegister.riskOwnerId,
            riskId: kri.riskRegister.id,
            kriName: kri.name,
            value: current,
            unit: kri.unit,
          });
        }
        return { breachStatus, riskId: kri.riskRegister.id };
      },
    );
    revalidatePath(`/risk-register/${result.riskId}`);
    return { success: true, data: { breachStatus: result.breachStatus } };
  } catch (error) {
    if (error instanceof ActionRefusal) {
      return { success: false, error: error.message };
    }
    logger.error({ error, kriId: v.kriId }, "Failed to update KRI thresholds");
    return { success: false, error: "Failed to update the thresholds." };
  }
}
