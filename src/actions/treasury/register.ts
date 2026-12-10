"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { isRegisterPeriod } from "@/lib/treasury-engine";
import { parseInvestmentCsv } from "@/lib/treasury-import";
import {
  NOT_ENABLED,
  errorMessage,
  formString,
  readCsvUpload,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

/**
 * Import the investment register for one period from CSV. The file replaces
 * every row already held for that period, in one transaction, so a quarter's
 * register is always one consistent upload. A file with any bad row is
 * refused whole, with every error listed.
 */
export async function importInvestmentRegister(
  formData: FormData,
): Promise<
  ActionResult<{ imported: number; replaced: number }> & { errors?: string[] }
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return {
      success: false,
      error: "You cannot change the investment register.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }

  const period = formString(formData, "period");
  if (!isRegisterPeriod(period)) {
    return { success: false, error: "Choose a period such as 2026-Q3." };
  }
  const upload = await readCsvUpload(formData, "file");
  if (!upload.ok) return { success: false, error: upload.error };

  const parsed = parseInvestmentCsv(upload.text);
  if (parsed.errors.length > 0) {
    return {
      success: false,
      error: `The file has ${parsed.errors.length} problem(s); nothing was imported.`,
      errors: parsed.errors.slice(0, 50),
    };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "treasury.register_imported",
      async (tx) => {
        const removed = await tx.investmentRecord.deleteMany({
          where: { tenantId, period },
        });
        await tx.investmentRecord.createMany({
          data: parsed.rows.map((r) => ({
            tenantId,
            period,
            securityName: r.securityName,
            isin: r.isin,
            securityType: r.securityType,
            classification: r.classification,
            faceValue: r.faceValue,
            bookValue: r.bookValue,
            marketValue: r.marketValue,
            holdingForm: r.holdingForm,
            sglAccount:
              r.holdingForm === "SGL" || r.holdingForm === "CSGL"
                ? r.holdingForm
                : null,
            rating: r.rating,
            maturityDate: r.maturityDate,
          })),
        });
        return { imported: parsed.rows.length, replaced: removed.count };
      },
    );
    revalidatePath("/treasury");
    revalidatePath("/treasury/register");
    return { success: true, data: result };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury register import failed");
    return { success: false, error: errorMessage(error) };
  }
}

export async function deleteInvestmentRecord(
  id: string,
): Promise<ActionResult> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return {
      success: false,
      error: "You cannot change the investment register.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const existing = await prismaForTenant(tenantId).investmentRecord.findFirst({
    where: { id, tenantId },
    select: { id: true },
  });
  if (!existing) return { success: false, error: "Holding not found." };

  try {
    await withAuditedMutation(
      userActor(session),
      "treasury.investment_deleted",
      async (tx) => {
        await tx.investmentRecord.deleteMany({ where: { id, tenantId } });
      },
    );
    revalidatePath("/treasury/register");
    return { success: true, data: null };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury holding delete failed");
    return { success: false, error: errorMessage(error) };
  }
}
