"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { getBranchIdsByCode } from "@/data-access/irac";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  ingestIracCsv,
  IRAC_MAX_ROWS,
  IRAC_MAX_REPORTED_ERRORS,
  type IracRowError,
} from "@/lib/irac-ingest";
import { logger } from "@/lib/logger";
import { ImportIracLoansSchema, type ImportIracLoansInput } from "./schemas";

const CHUNK = 1000;

type Result =
  | {
      success: true;
      data: {
        importId: string;
        accepted: number;
        rejected: number;
        errors: IracRowError[];
      };
    }
  | { success: false; error: string };

/** Today's calendar date in India, where every UCB operates. */
function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Import a CBS loan export as an as-on-date batch (SDD M16 step 1).
 *
 * Parsing and schema validation run on the server. A file missing a required
 * column is refused whole; otherwise invalid rows (including unknown branch
 * codes) are counted, the first 200 errors kept on the import, and the valid
 * rows stored. Imports are never edited or replaced: a corrected file is a
 * new import.
 */
export async function importIracLoans(
  input: ImportIracLoansInput,
): Promise<Result> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "irac:run")) {
    return {
      success: false,
      error: "You do not have permission to import loan data.",
    };
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.irac))) {
    return { success: false, error: "The IRAC module is not enabled." };
  }

  const parsed = ImportIracLoansSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input.",
    };
  }
  const { asOnDate, fileName, csvText } = parsed.data;
  if (asOnDate > todayIst()) {
    return { success: false, error: "The as-on date cannot be in the future." };
  }

  try {
    const ingest = ingestIracCsv(csvText, asOnDate);
    if (ingest.missingColumns.length > 0) {
      return {
        success: false,
        error: `The file is missing: ${ingest.missingColumns.join(", ")}.`,
      };
    }
    if (ingest.totalRows > IRAC_MAX_ROWS) {
      return {
        success: false,
        error: `The file has ${ingest.totalRows} rows; the limit is ${IRAC_MAX_ROWS}. Split it by branch.`,
      };
    }

    const branchIds = await getBranchIdsByCode(tenantId);
    const errors: IracRowError[] = [...ingest.errors];
    let rejected = ingest.rejectedRows;
    const rows = ingest.rows.flatMap((row) => {
      const branchId = branchIds.get(row.branchCode.toUpperCase());
      if (!branchId) {
        rejected++;
        errors.push({
          rowNumber: row.rowNumber,
          field: "Branch code",
          message: `"${row.branchCode}" is not a branch of this bank.`,
        });
        return [];
      }
      return [{ ...row, branchId }];
    });
    errors.sort((a, b) => a.rowNumber - b.rowNumber);

    if (rows.length === 0) {
      const first = errors
        .slice(0, 3)
        .map((e) => `row ${e.rowNumber} ${e.field}: ${e.message}`)
        .join("; ");
      return {
        success: false,
        error: `No valid rows to import${first ? ` (${first})` : ""}.`,
      };
    }

    const fileHash = createHash("sha256").update(csvText).digest("hex");
    const keptErrors = errors.slice(0, IRAC_MAX_REPORTED_ERRORS);

    const importId = await withAuditedMutation(
      userActor(session),
      "irac.loans_imported",
      async (tx) => {
        const imp = await tx.iracImport.create({
          data: {
            tenantId,
            asOnDate: new Date(`${asOnDate}T00:00:00.000Z`),
            fileName,
            fileHash,
            totalRows: ingest.totalRows,
            acceptedRows: rows.length,
            rejectedRows: rejected,
            validationErrors:
              keptErrors.length > 0
                ? (keptErrors as unknown as Prisma.InputJsonValue)
                : undefined,
            uploadedById: session.user.id,
          },
          select: { id: true },
        });
        for (let i = 0; i < rows.length; i += CHUNK) {
          await tx.iracLoanRecord.createMany({
            data: rows.slice(i, i + CHUNK).map((r) => ({
              tenantId,
              importId: imp.id,
              branchId: r.branchId,
              rowNumber: r.rowNumber,
              accountNo: r.accountNo,
              borrowerName: r.borrowerName,
              product: r.product,
              facilityType: r.facilityType,
              sector: r.sector,
              sanctionLimit: r.sanctionLimit,
              outstanding: r.outstanding,
              overdueSince: r.overdueSince
                ? new Date(`${r.overdueSince}T00:00:00.000Z`)
                : null,
              dpd: r.dpd,
              securityValue: r.securityValue,
              bankClassification: r.bankClassification,
              bankProvision: r.bankProvision,
            })),
          });
        }
        return imp.id;
      },
    );

    revalidatePath("/irac");
    return {
      success: true,
      data: {
        importId,
        accepted: rows.length,
        rejected,
        errors: keptErrors.slice(0, 50),
      },
    };
  } catch (error) {
    logger.error(
      { error, action: "irac_import", tenantId },
      "IRAC import failed",
    );
    return { success: false, error: "Failed to import the loan data." };
  }
}
