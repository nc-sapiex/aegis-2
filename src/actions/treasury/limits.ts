"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  normaliseRating,
  validateLimits,
  type TreasuryLimits,
} from "@/lib/treasury-engine";
import {
  NOT_ENABLED,
  errorMessage,
  isoDate,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

/** Save the bank's treasury limit parameters (one row per tenant). */
export async function saveTreasuryLimits(
  input: TreasuryLimits,
): Promise<ActionResult> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot change treasury limits." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const problem = validateLimits(input);
  if (problem) return { success: false, error: problem };

  const data = {
    brokerSharePct: input.brokerSharePct,
    nonSlrCapPct: input.nonSlrCapPct,
    nonSlrMinRating: normaliseRating(input.nonSlrMinRating)!,
    htmCeilingPct: input.htmCeilingPct,
    singleBankPct: input.singleBankPct,
    singleBankBasis: input.singleBankBasis,
    aggregateInterbankPct: input.aggregateInterbankPct,
    aggregateInterbankBasis: input.aggregateInterbankBasis,
    ucbToUcbPct: input.ucbToUcbPct,
    ucbToUcbBasis: input.ucbToUcbBasis,
    weakBankProvisionPct: input.weakBankProvisionPct,
    updatedById: session.user.id,
  };

  try {
    await withAuditedMutation(
      userActor(session),
      "treasury.limits_saved",
      async (tx) => {
        await tx.treasuryLimitConfig.upsert({
          where: { tenantId },
          create: { tenantId, ...data },
          update: data,
        });
      },
    );
    revalidatePath("/treasury", "layout");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury limits save failed");
    return { success: false, error: errorMessage(error) };
  }
}

export type BalanceFigureInput = {
  asOfDate: string; // yyyy-mm-dd
  totalDeposits: number;
  netWorth: number;
  source?: string;
};

/** Record total deposits and net worth as at a date (the limits' bases). */
export async function addBalanceFigure(
  input: BalanceFigureInput,
): Promise<ActionResult> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return {
      success: false,
      error: "You cannot record balance-sheet figures.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const asOfDate = isoDate(input.asOfDate);
  if (!asOfDate) return { success: false, error: "Enter the as-of date." };
  if (!Number.isFinite(input.totalDeposits) || input.totalDeposits <= 0) {
    return {
      success: false,
      error: "Total deposits must be a positive amount.",
    };
  }
  if (!Number.isFinite(input.netWorth)) {
    return { success: false, error: "Net worth must be an amount." };
  }

  try {
    await withAuditedMutation(
      userActor(session),
      "treasury.balance_figure_saved",
      async (tx) => {
        await tx.treasuryBalanceFigure.upsert({
          where: { tenantId_asOfDate: { tenantId, asOfDate } },
          create: {
            tenantId,
            asOfDate,
            totalDeposits: input.totalDeposits,
            netWorth: input.netWorth,
            source: input.source?.trim() || null,
            createdById: session.user.id,
          },
          update: {
            totalDeposits: input.totalDeposits,
            netWorth: input.netWorth,
            source: input.source?.trim() || null,
          },
        });
      },
    );
    revalidatePath("/treasury", "layout");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury balance figure failed");
    return { success: false, error: errorMessage(error) };
  }
}
