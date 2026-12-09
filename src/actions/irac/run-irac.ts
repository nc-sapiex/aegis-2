"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { getIracImportForRun, getIracParameterState } from "@/data-access/irac";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  runIrac as runIracEngine,
  canonicalEngineInput,
  canonicalEngineOutput,
} from "@/lib/irac-engine";
import { logger } from "@/lib/logger";
import { RunIracSchema, type RunIracInput } from "./schemas";

const CHUNK = 1000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const asDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/**
 * Recompute IRAC for one import under the tenant's current parameter version
 * and write the run log, positions and exceptions (SDD M16 steps 2–4).
 *
 * The run is created complete in one transaction and never updated. It
 * records the sha256 of the canonical engine input, the parameter version and
 * a snapshot of the parameter values, an outputs summary, and the sha256 of
 * the canonical per-account output, so a later reader can show which data and
 * which rules produced it. Re-running an import makes a new run; earlier runs
 * stay as they were.
 *
 * Reads and the engine run before the transaction opens, so the transaction
 * only inserts (import rows are immutable, so nothing can move in between).
 */
export async function runIrac(
  input: RunIracInput,
): Promise<
  | { success: true; data: { runId: string; exceptionCount: number } }
  | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "irac:run")) {
    return {
      success: false,
      error: "You do not have permission to run IRAC recomputation.",
    };
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.irac))) {
    return { success: false, error: "The IRAC module is not enabled." };
  }

  const parsed = RunIracSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input.",
    };
  }

  try {
    const imp = await getIracImportForRun(tenantId, parsed.data.importId);
    if (!imp) return { success: false, error: "Import not found." };
    if (imp.loans.length === 0) {
      return { success: false, error: "The import has no accounts." };
    }

    const { current } = await getIracParameterState(tenantId);
    const result = runIracEngine(imp.loans, current.parameters, imp.asOnDate);
    const inputsHash = sha256(canonicalEngineInput(imp.loans, imp.asOnDate));
    const outputsHash = sha256(canonicalEngineOutput(result.positions));

    const positions = result.positions.map((p) => ({ ...p, id: randomUUID() }));
    const exceptions = positions.flatMap((p) =>
      p.exceptions.map((e) => ({
        tenantId,
        positionId: p.id,
        branchId: p.branchId,
        accountNo: p.accountNo,
        type: e.type,
        severity: e.severity,
        amount: e.amount,
        detail: e.detail,
      })),
    );

    const runId = await withAuditedMutation(
      userActor(session),
      "irac.run_completed",
      async (tx) => {
        const run = await tx.iracRun.create({
          data: {
            tenantId,
            importId: parsed.data.importId,
            asOnDate: asDate(imp.asOnDate),
            parameterVersion: current.version,
            parametersSnapshot:
              current.parameters as unknown as Prisma.InputJsonValue,
            inputsHash,
            outputsHash,
            outputsSummary: result.summary as unknown as Prisma.InputJsonValue,
            accountCount: positions.length,
            exceptionCount: exceptions.length,
            runById: session.user.id,
          },
          select: { id: true },
        });
        for (let i = 0; i < positions.length; i += CHUNK) {
          await tx.iracPosition.createMany({
            data: positions.slice(i, i + CHUNK).map((p) => ({
              id: p.id,
              tenantId,
              runId: run.id,
              recordId: p.recordId,
              branchId: p.branchId,
              accountNo: p.accountNo,
              dpd: p.dpd,
              npaDate: p.npaDate ? asDate(p.npaDate) : null,
              computedClassification: p.computedClassification,
              computedProvision: p.computedProvision,
              securedPortion: p.securedPortion,
              unsecuredPortion: p.unsecuredPortion,
              bankClassification: p.bankClassification,
              bankProvision: p.bankProvision,
              provisionShortfall: p.provisionShortfall,
              deviations: p.deviations,
            })),
          });
        }
        for (let i = 0; i < exceptions.length; i += CHUNK) {
          await tx.iracException.createMany({
            data: exceptions
              .slice(i, i + CHUNK)
              .map((e) => ({ ...e, runId: run.id })),
          });
        }
        return run.id;
      },
    );

    revalidatePath("/irac");
    return {
      success: true,
      data: { runId, exceptionCount: exceptions.length },
    };
  } catch (error) {
    logger.error({ error, action: "irac_run", tenantId }, "IRAC run failed");
    return { success: false, error: "Failed to run IRAC recomputation." };
  }
}
