import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
} from "../../../../tests/integration/harness";

/**
 * M16 IRAC end to end on a real database: CSV import with schema
 * validation, a run that writes the immutable log, positions and exceptions
 * under RLS, and a second run that leaves the first untouched.
 *
 * Written, not run locally (CLAUDE.md: integration runs in CI).
 */

const AS_ON = "2026-03-31";
const CSV = [
  "Branch Code,Account No,Product,Sanction Limit,Outstanding,Overdue Since,DPD,Security Value,Asset Classification,Provision Held",
  // standard, provision matches (0.40% of 1,00,000)
  "B01,A001,TL,100000,100000,,0,0,Standard,400",
  // 120 DPD, bank says Standard → delayed NPA + shortfall (10,000 − 400)
  "B01,A002,TL,100000,100000,,120,0,Standard,400",
  // unknown branch → rejected at import
  "ZZ9,A003,TL,100000,100000,,0,0,Standard,400",
  // second branch, sub-standard correctly classified and provided
  "B02,A004,TL,100000,100000,,100,0,Sub-Standard,10000",
].join("\n");

async function seed(features: string[], roles: string[] = ["CAE"]) {
  const tenant = await createTenant("IRAC Bank");
  await withFixtures(async () => {
    await integrationOwner.tenant.update({
      where: { id: tenant.id },
      data: { settings: { features } },
    });
    for (const code of ["B01", "B02"]) {
      await integrationOwner.branch.create({
        data: {
          tenantId: tenant.id,
          code,
          name: `Branch ${code}`,
          city: "Pune",
          state: "Maharashtra",
          loanProducts: [],
        },
      });
    }
  });
  const user = await createUser(tenant.id, roles);
  mockSessionModule(fakeSession({ id: user.id, tenantId: tenant.id, roles }));
  return { tenantId: tenant.id, userId: user.id };
}

async function loadActions() {
  const { importIracLoans } = await import("../import-loans");
  const { runIrac } = await import("../run-irac");
  return { importIracLoans, runIrac };
}

describe("IRAC import and run", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("imports, recomputes and logs an immutable run with exceptions", async () => {
    const { tenantId, userId } = await seed(["irac"]);
    const { importIracLoans, runIrac } = await loadActions();

    const imported = await importIracLoans({
      asOnDate: AS_ON,
      fileName: "cbs-loans.csv",
      csvText: CSV,
    });
    expect(imported.success).toBe(true);
    if (!imported.success) return;
    expect(imported.data.accepted).toBe(3);
    expect(imported.data.rejected).toBe(1);
    expect(imported.data.errors).toEqual([
      {
        rowNumber: 4,
        field: "Branch code",
        message: '"ZZ9" is not a branch of this bank.',
      },
    ]);

    const imp = await integrationOwner.iracImport.findFirstOrThrow({
      where: { tenantId, id: imported.data.importId },
    });
    expect(imp.fileHash).toBe(createHash("sha256").update(CSV).digest("hex"));
    expect(imp.uploadedById).toBe(userId);
    expect(
      await integrationOwner.iracLoanRecord.count({
        where: { tenantId, importId: imp.id },
      }),
    ).toBe(3);

    const run = await runIrac({ importId: imp.id });
    expect(run.success).toBe(true);
    if (!run.success) return;
    expect(run.data.exceptionCount).toBe(2);

    const log = await integrationOwner.iracRun.findFirstOrThrow({
      where: { tenantId, id: run.data.runId },
    });
    expect(log.parameterVersion).toBe(0);
    expect(log.accountCount).toBe(3);
    expect(log.exceptionCount).toBe(2);
    expect(log.inputsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(log.outputsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(log.runById).toBe(userId);
    const summary = log.outputsSummary as {
      provisionShortfall: number;
      computedNpaAccounts: number;
      bankNpaAccounts: number;
    };
    expect(summary.provisionShortfall).toBe(9600);
    expect(summary.computedNpaAccounts).toBe(2);
    expect(summary.bankNpaAccounts).toBe(1);

    const exceptions = await integrationOwner.iracException.findMany({
      where: { tenantId, runId: log.id },
      orderBy: { type: "asc" },
    });
    expect(exceptions.map((e) => [e.accountNo, e.type, e.severity])).toEqual([
      ["A002", "DELAYED_NPA_RECOGNITION", "HIGH"],
      ["A002", "PROVISION_SHORTFALL", "MEDIUM"],
    ]);
    expect(Number(exceptions[1].amount)).toBe(9600);

    const positions = await integrationOwner.iracPosition.findMany({
      where: { tenantId, runId: log.id },
      orderBy: { accountNo: "asc" },
    });
    expect(positions.map((p) => p.computedClassification)).toEqual([
      "STANDARD",
      "SUB_STANDARD",
      "SUB_STANDARD",
    ]);

    // A second run is a new log row; the first is byte-for-byte unchanged.
    const again = await runIrac({ importId: imp.id });
    expect(again.success).toBe(true);
    if (!again.success) return;
    expect(again.data.runId).not.toBe(log.id);
    const firstAfter = await integrationOwner.iracRun.findFirstOrThrow({
      where: { tenantId, id: log.id },
    });
    expect(firstAfter).toEqual(log);
    const second = await integrationOwner.iracRun.findFirstOrThrow({
      where: { tenantId, id: again.data.runId },
    });
    expect(second.inputsHash).toBe(log.inputsHash);
    expect(second.outputsHash).toBe(log.outputsHash);
  });

  it("refuses when the irac flag is off", async () => {
    await seed([]);
    const { importIracLoans } = await loadActions();
    const res = await importIracLoans({
      asOnDate: AS_ON,
      fileName: "cbs-loans.csv",
      csvText: CSV,
    });
    expect(res).toEqual({
      success: false,
      error: "The IRAC module is not enabled.",
    });
  });

  it("refuses a role without irac:run", async () => {
    await seed(["irac"], ["RISK_HEAD"]);
    const { importIracLoans } = await loadActions();
    const res = await importIracLoans({
      asOnDate: AS_ON,
      fileName: "cbs-loans.csv",
      csvText: CSV,
    });
    expect(res.success).toBe(false);
  });
});
