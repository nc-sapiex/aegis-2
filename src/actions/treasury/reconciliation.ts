"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { isRegisterPeriod, reconcileHoldings } from "@/lib/treasury-engine";
import { parseStatementCsv } from "@/lib/treasury-import";
import {
  NOT_ENABLED,
  errorMessage,
  formString,
  isoDate,
  readCsvUpload,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

/**
 * Reconcile a period's SGL or CSGL holdings in the register against an
 * uploaded RBI / custodian statement, and store the result line by line.
 */
export async function runReconciliation(
  formData: FormData,
): Promise<ActionResult<{ id: string }> & { errors?: string[] }> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot run a reconciliation." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }

  const period = formString(formData, "period");
  const source = formString(formData, "source");
  const statementDate = isoDate(formString(formData, "statementDate"));
  if (!isRegisterPeriod(period)) {
    return {
      success: false,
      error: "Choose a register period such as 2026-Q3.",
    };
  }
  if (source !== "SGL" && source !== "CSGL") {
    return { success: false, error: "Choose SGL or CSGL." };
  }
  if (!statementDate) {
    return { success: false, error: "Enter the statement date." };
  }
  const upload = await readCsvUpload(formData, "file");
  if (!upload.ok) return { success: false, error: upload.error };

  const parsed = parseStatementCsv(upload.text);
  if (parsed.errors.length > 0) {
    return {
      success: false,
      error: `The statement has ${parsed.errors.length} problem(s); nothing was reconciled.`,
      errors: parsed.errors.slice(0, 50),
    };
  }

  const holdings = await prismaForTenant(tenantId).investmentRecord.findMany({
    where: {
      tenantId,
      period,
      OR: [{ holdingForm: source }, { holdingForm: null, sglAccount: source }],
    },
    select: { tenantId: true, isin: true, faceValue: true },
  });
  if (holdings.length === 0) {
    return {
      success: false,
      error: `The register for ${period} has no ${source} holdings. Import the register first.`,
    };
  }

  const result = reconcileHoldings(
    holdings
      .filter((h) => h.isin)
      .map((h) => ({
        isin: h.isin!,
        faceValue: Number(h.faceValue.toString()),
      })),
    parsed.rows,
  );

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.reconciliation_run",
      async (tx) => {
        const recon = await tx.treasuryReconciliation.create({
          data: {
            tenantId,
            period,
            source,
            statementDate,
            statementFileName: upload.name.slice(0, 200),
            matchedCount: result.matchedCount,
            differenceCount: result.differenceCount,
            registerOnlyCount: result.registerOnlyCount,
            statementOnlyCount: result.statementOnlyCount,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        await tx.treasuryReconciliationLine.createMany({
          data: result.lines.map((l) => ({
            tenantId,
            reconciliationId: recon.id,
            isin: l.isin,
            registerFace: l.registerFace,
            statementFace: l.statementFace,
            difference: l.difference,
            status: l.status,
          })),
        });
        // The latest reconciliation decides each holding's reconciled flag.
        const sourceHoldings = {
          tenantId,
          period,
          OR: [
            { holdingForm: source },
            { holdingForm: null, sglAccount: source },
          ],
        };
        await tx.investmentRecord.updateMany({
          where: sourceHoldings,
          data: { reconciled: false },
        });
        await tx.investmentRecord.updateMany({
          where: {
            ...sourceHoldings,
            isin: {
              in: result.lines
                .filter((l) => l.status === "MATCHED")
                .map((l) => l.isin),
            },
          },
          data: { reconciled: true },
        });
        return recon.id;
      },
    );
    revalidatePath("/treasury/reconciliation");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury reconciliation failed");
    return { success: false, error: errorMessage(error) };
  }
}
