import { beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { systemActor } from "@/data-access/audited-mutation";
import {
  executeCaRuleRun,
  ingestCaBatch,
} from "@/data-access/continuous-auditing-runner";
import { csvUploadBatch } from "@/lib/ca-data-source";
import { findRulePack } from "@/lib/ca-rule-packs";
import {
  createTenant,
  createUser,
  integrationOwner,
  integrationPrisma,
  resetDatabase,
  withFixtures,
} from "../../../tests/integration/harness";

/**
 * Continuous auditing end to end against Postgres with RLS: a CSV batch is
 * ingested, the NPA pack's rules run, exceptions land with branch linkage,
 * the CAE is told in the bell, and a second run over the same data creates
 * nothing and leaves a closed exception closed.
 *
 * Written for CI's integration-test job; not run locally (see CLAUDE.md).
 */
let tenantId: string;
let caeId: string;

const LOANS_CSV = [
  "Account No,Branch Code,Borrower Name,Sanction Date,Sanction Amount,Outstanding,DPD,Asset Class",
  "L001,B001,Asha Traders,01/04/2024,500000,420000,95,SMA2", // NP-02
  "L002,B001,Ravi Stores,01/04/2024,300000,250000,75,SMA1", // NP-01
  "L003,B002,Meena Foods,01/04/2024,200000,150000,10,STANDARD",
  "L003,B002,Duplicate Row,01/04/2024,200000,150000,10,STANDARD", // duplicate key
  "L004,B002,,01/04/2024,100000,90000,0,STANDARD", // missing borrower
].join("\n");

beforeEach(async () => {
  await resetDatabase();
  tenantId = (await createTenant("CA Test Bank")).id;
  caeId = (await createUser(tenantId, ["CAE"])).id;
  await withFixtures(async () => {
    for (const code of ["B001", "B002"]) {
      await integrationOwner.branch.create({
        data: {
          tenantId,
          code,
          name: `Branch ${code}`,
          city: "Pune",
          state: "MH",
        },
      });
    }
    const pack = findRulePack("npa")!;
    for (const rule of pack.rules) {
      await integrationOwner.caRule.create({
        data: {
          tenantId,
          code: rule.code,
          name: rule.name,
          category: pack.category,
          domain: rule.domain,
          severity: rule.severity,
          definition: rule.definition as unknown as Prisma.InputJsonValue,
          packCode: pack.code,
          packVersion: pack.version,
        },
      });
    }
  });
});

describe("continuous auditing", () => {
  it("ingests a CSV with a quality report, runs rules, and stays idempotent", async () => {
    const actor = systemActor(tenantId);
    const { uploadId, report } = await ingestCaBatch(
      actor,
      csvUploadBatch({
        domain: "LOANS",
        fileName: "loans.csv",
        asOfDate: "2026-12-01",
        text: LOANS_CSV,
      }),
      caeId,
    );
    expect(report).toMatchObject({
      totalRows: 5,
      validRows: 3,
      duplicateCount: 1,
      missingCount: 1,
    });
    expect(
      await integrationOwner.caDataRow.count({ where: { tenantId, uploadId } }),
    ).toBe(3);

    const first = await executeCaRuleRun(actor, "SCHEDULED");
    expect(first.exceptionsCreated).toBe(2);
    expect(first.newHighOrCritical).toBe(2);

    const exceptions = await integrationOwner.dataException.findMany({
      where: { tenantId },
      include: { rule: { select: { code: true } } },
      orderBy: { rowRef: "asc" },
    });
    expect(exceptions.map((e) => [e.rule.code, e.rowRef, e.status])).toEqual([
      ["NP-02", "L001", "OPEN"],
      ["NP-01", "L002", "OPEN"],
    ]);
    const b001 = await integrationOwner.branch.findFirst({
      where: { tenantId, code: "B001" },
    });
    expect(exceptions.every((e) => e.branchId === b001?.id)).toBe(true);

    const bell = await integrationOwner.inAppNotification.findMany({
      where: { tenantId, recipientId: caeId },
    });
    expect(bell).toHaveLength(1);
    expect(bell[0].type).toBe("ca.exceptions_detected");

    // FORCE RLS: the app connection sees none of these rows without a
    // tenant context.
    expect(
      await integrationPrisma.dataException.count({ where: { tenantId } }),
    ).toBe(0);

    await withFixtures(() =>
      integrationOwner.dataException.update({
        where: { id: exceptions[0].id },
        data: { status: "CLOSED", notes: "Reclassified to NPA in December" },
      }),
    );

    const second = await executeCaRuleRun(actor, "SCHEDULED");
    expect(second.exceptionsCreated).toBe(0);
    expect(second.matches).toBe(2);
    const after = await integrationOwner.dataException.findMany({
      where: { tenantId },
      orderBy: { rowRef: "asc" },
    });
    expect(after.map((e) => e.status)).toEqual(["CLOSED", "OPEN"]);
    expect(
      await integrationOwner.caRuleRun.count({ where: { tenantId } }),
    ).toBe(2);
  });

  it("records a file missing required columns as a rejected upload with no rows", async () => {
    const { uploadId, report } = await ingestCaBatch(
      systemActor(tenantId),
      csvUploadBatch({
        domain: "LOANS",
        fileName: "bad.csv",
        asOfDate: "2026-12-01",
        text: "Account No,Outstanding\nL1,100",
      }),
      null,
    );
    expect(report.missingColumns.length).toBeGreaterThan(0);
    const upload = await integrationOwner.caDataUpload.findUnique({
      where: { id: uploadId },
    });
    expect(upload?.validRows).toBe(0);
    const run = await executeCaRuleRun(systemActor(tenantId), "MANUAL");
    expect(run.rulesEvaluated).toBe(0);
  });
});
